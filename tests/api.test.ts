import request from 'supertest';
import { app } from '../src/app';
import { db, client } from '../src/db';
import { bookingsTable, roomsInventoryTable, hotelsTable, roomsTypeTable, usersTable } from '../src/db/schema';
import { eq, and, sql } from 'drizzle-orm';
import { redis } from '../src/lock';

describe('Hotel Reservation API Integration Tests', () => {
    let hotelId: number;
    let roomTypeId: number;
    let userId: number;

    beforeAll(async () => {
        console.log('Test Setup: Cleaning DB...');
        // Ensure we have a clean state and some seed data
        await db.delete(bookingsTable);
        await db.delete(roomsInventoryTable);
        console.log('Test Setup: DB Cleaned.');
        
        // Ensure hotel, room type, and user exist
        const [hotel] = await db.insert(hotelsTable).values({ name: 'Test Hotel', city: 'Test City' }).returning({ id: hotelsTable.id });
        hotelId = hotel.id;

        const [roomType] = await db.insert(roomsTypeTable).values({ name: 'Deluxe', description: 'Fancy' }).returning({ id: roomsTypeTable.id });
        roomTypeId = roomType.id;

        const [user] = await db.insert(usersTable).values({ name: 'Test User', email: `test-${Date.now()}@example.com` }).returning({ id: usersTable.id });
        userId = user.id;

        // Seed Inventory for a specific date
        await db.insert(roomsInventoryTable).values({
            hotelId,
            roomTypeId,
            date: '2024-12-31',
            total: 10,
            booked: 0
        });

        // Seed Redis
        await redis.set(`inventory:hotel:${hotelId}:room:${roomTypeId}:date:2024-12-31`, 10);
    }, 60000); // Increased timeout to 60s

    afterAll(async () => {
        const { reservationBatcher } = await import('../src/services/ReservationBatcher');
        reservationBatcher.shutdown();
        await client.end(); // Close postgres connection
    });

    test('GET /api/hotels - should return list of hotels', async () => {
        const res = await request(app).get('/api/hotels');
        expect(res.status).toBe(200);
        expect(Array.isArray(res.body)).toBe(true);
        expect(res.body.length).toBeGreaterThan(0);
    });

    test('GET /api/hotels/:id/rooms - should return room types', async () => {
        const res = await request(app).get(`/api/hotels/${hotelId}/rooms`);
        expect(res.status).toBe(200);
        expect(Array.isArray(res.body)).toBe(true);
    });

    test('POST /api/bookings/reserve - happy path', async () => {
        const res = await request(app)
            .post('/api/bookings/reserve')
            .send({
                userId,
                hotelId,
                roomTypeId,
                checkInDate: '2024-12-31',
                checkOutDate: '2025-01-01'
            });

        if (res.status !== 200) {
            console.error('Reservation failed:', res.body);
        }
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('PENDING');
        expect(res.body.bookingId).toBeDefined();

        // Verify DB update
        const [inv] = await db.select().from(roomsInventoryTable).where(eq(roomsInventoryTable.date, '2024-12-31'));
        expect(inv.booked).toBe(1);
    });

    test('Lazy Cleanup: should release expired bookings and allow new reservation', async () => {
        // 1. Manually create an expired booking
        const [expiredBooking] = await db.insert(bookingsTable).values({
            userId,
            hotelId,
            roomTypeId,
            checkInDate: '2024-12-31',
            checkOutDate: '2025-01-01',
            amount: 2000,
            status: 'PENDING',
            expiresAt: sql`now() - interval '1 minute'`
        }).returning({ id: bookingsTable.id });

        // Update DB inventory for that expired booking (manual increment to simulate prior state)
        await db.update(roomsInventoryTable)
            .set({ booked: sql`${roomsInventoryTable.booked} + 1` })
            .where(eq(roomsInventoryTable.date, '2024-12-31'));
        
        // Current booked should be 1 (from previous test) + 1 (manual) = 2
        let [inv] = await db.select().from(roomsInventoryTable).where(eq(roomsInventoryTable.date, '2024-12-31'));
        expect(inv.booked).toBe(2);

        // 2. Perform a new reservation
        const res = await request(app)
            .post('/api/bookings/reserve')
            .send({
                userId,
                hotelId,
                roomTypeId,
                checkInDate: '2024-12-31',
                checkOutDate: '2025-01-01'
            });

        expect(res.status).toBe(200);

        // 2b. Manually trigger cleanup since it's now a background process
        const { BookingController } = await import('../src/controllers/BookingController');
        const bookingController = new BookingController();
        await bookingController.releaseExpiredBookings();

        // 3. Verify the expired booking is now CANCELLED
        const [updatedExpired] = await db.select().from(bookingsTable).where(eq(bookingsTable.id, expiredBooking.id));
        console.log('DEBUG Test: expiredBooking.id =', expiredBooking.id);
        console.log('DEBUG Test: updatedExpired =', updatedExpired);
        expect(updatedExpired.status).toBe('CANCELLED');

        // 4. Verify Inventory: 
        // Start: 2
        // Expired released: -1
        // New success: +1
        // Final: 2
        inv = (await db.select().from(roomsInventoryTable).where(eq(roomsInventoryTable.date, '2024-12-31')))[0];
        expect(inv.booked).toBe(2);

        // 5. Verify Redis:
        // Initial Seed: 10
        // Prev Reserve: 9
        // Manual DB fake: 9 (still)
        // New Reserve (Triggers cleanup): 10 (released) -> 9 (new reserve) = 9
        const redisVal = await redis.get(`inventory:hotel:${hotelId}:room:${roomTypeId}:date:2024-12-31`);
        expect(Number(redisVal)).toBe(9);
    });

    test('POST /api/bookings/:id/pay - should succeed if not expired', async () => {
        // Create fresh booking
        const resReserve = await request(app)
            .post('/api/bookings/reserve')
            .send({
                userId,
                hotelId,
                roomTypeId,
                checkInDate: '2024-12-31',
                checkOutDate: '2025-01-01'
            });
        
        const bookingId = resReserve.body.bookingId;

        const resPay = await request(app).post(`/api/bookings/${bookingId}/pay`);
        // Note: Payment simulator is random, but we check if it handled the state correctly.
        // It could be 200 (CONFIRMED) or 402 (Payment failed). 
        // Both imply the booking ID and state check passed.
        expect([200, 402]).toContain(resPay.status);
    });
});
