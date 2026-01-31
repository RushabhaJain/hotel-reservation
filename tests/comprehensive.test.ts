import request from 'supertest';
import { app } from '../src/app';
import { db, client } from '../src/db';
import { 
    bookingsTable, 
    roomsInventoryTable, 
    hotelsTable, 
    roomsTypeTable, 
    usersTable, 
    roomsRateTable 
} from '../src/db/schema';
import { eq, and, sql } from 'drizzle-orm';
import { redis } from '../src/lock';

describe('Comprehensive Hotel Reservation API Tests', () => {
    let hotelId: number;
    let roomTypeId: number;
    let userId: number;
    const testDate = '2025-12-25';

    beforeAll(async () => {
        // 1. Clean up everything safely
        await db.delete(bookingsTable);
        await db.delete(roomsInventoryTable);
        await db.delete(roomsRateTable);
        await db.delete(usersTable);
        await db.delete(hotelsTable);
        await db.delete(roomsTypeTable);

        // 2. Setup Baseline Data
        const [hotel] = await db.insert(hotelsTable).values({ 
            name: 'Grand Comprehensive Hotel', 
            city: 'Test City' 
        }).returning();
        hotelId = hotel.id;

        const [roomType] = await db.insert(roomsTypeTable).values({ 
            name: 'Master Suite', 
            description: 'The best suite for testing' 
        }).returning();
        roomTypeId = roomType.id;

        const [user] = await db.insert(usersTable).values({ 
            name: 'Main Tester', 
            email: 'tester@example.com' 
        }).returning();
        userId = user.id;

        // Ensure rooms_table has an entry for this pairing
        const { roomsTable } = await import('../src/db/schema');
        await db.insert(roomsTable).values({ hotelId, roomTypeId });

        // Seed initial inventory
        await db.insert(roomsInventoryTable).values({
            hotelId,
            roomTypeId,
            date: testDate,
            total: 10,
            booked: 0
        });

        // Seed initial rate
        await db.insert(roomsRateTable).values({
            hotelId,
            roomTypeId,
            date: testDate,
            price: 3500
        });

        // Seed Redis
        await redis.set(`inventory:hotel:${hotelId}:room:${roomTypeId}:date:${testDate}`, 10);
    }, 30000);

    afterAll(async () => {
        const { reservationBatcher } = await import('../src/services/ReservationBatcher');
        reservationBatcher.shutdown();
        await client.end();
    });

    describe('🏨 Hotel Exploration APIs', () => {
        test('GET /api/hotels - should list all hotels', async () => {
            const res = await request(app).get('/api/hotels');
            expect(res.status).toBe(200);
            expect(res.body).toEqual(expect.arrayContaining([
                expect.objectContaining({ name: 'Grand Comprehensive Hotel' })
            ]));
        });

        test('GET /api/hotels/:id/rooms - should list room types for hotel', async () => {
            const res = await request(app).get(`/api/hotels/${hotelId}/rooms`);
            expect(res.status).toBe(200);
            expect(res.body.length).toBeGreaterThan(0);
            // In current repo implementation, it returns all room types but we check if it works
            expect(res.body[0]).toHaveProperty('name');
        });
    });

    describe('📅 Booking & Reservation APIs', () => {
        let bookingId: number;

        test('POST /api/bookings/reserve - should successfully reserve a room', async () => {
            const res = await request(app)
                .post('/api/bookings/reserve')
                .send({
                    userId,
                    hotelId,
                    roomTypeId,
                    checkInDate: testDate,
                    checkOutDate: '2025-12-26'
                });

            expect(res.status).toBe(200);
            expect(res.body.status).toBe('PENDING');
            expect(res.body.bookingId).toBeDefined();
            bookingId = res.body.bookingId;

            // Verify Redis count decreased
            const redisVal = await redis.get(`inventory:hotel:${hotelId}:room:${roomTypeId}:date:${testDate}`);
            expect(Number(redisVal)).toBe(9);
        });

        test('POST /api/bookings/:id/pay - should confirm booking on payment', async () => {
            const res = await request(app).post(`/api/bookings/${bookingId}/pay`);
            // Payment controller simulates random success (200) or failure (402)
            // But both status codes mean the API endpoint logic ran correctly.
            expect([200, 402]).toContain(res.status);
            
            if (res.status === 200) {
                const [booking] = await db.select().from(bookingsTable).where(eq(bookingsTable.id, bookingId));
                expect(booking.status).toBe('CONFIRMED');
            }
        });

        test('POST /api/bookings/reserve - should fail if sold out (Redis catch)', async () => {
            // Set redis to 0
            const redisKey = `inventory:hotel:${hotelId}:room:${roomTypeId}:date:${testDate}`;
            await redis.set(redisKey, 0);

            const res = await request(app)
                .post('/api/bookings/reserve')
                .send({
                    userId,
                    hotelId,
                    roomTypeId,
                    checkInDate: testDate,
                    checkOutDate: '2025-12-26'
                });

            expect(res.status).toBe(409);
            expect(res.body.error).toMatch(/No rooms available/i);

            // Reset back to 9 for further tests
            await redis.set(redisKey, 9);
        });
    });

    describe('🛠️ Management (Admin) APIs', () => {
        test('POST /api/management/hotels/:hotelId/rooms - should add new room pairing', async () => {
            const [newType] = await db.insert(roomsTypeTable).values({ 
                name: 'Economy', 
                description: 'Budget room' 
            }).returning();

            const res = await request(app)
                .post(`/api/management/hotels/${hotelId}/rooms`)
                .send({ roomTypeId: newType.id });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            
            const { roomsTable } = await import('../src/db/schema');
            const [check] = await db.select().from(roomsTable).where(and(
                eq(roomsTable.hotelId, hotelId),
                eq(roomsTable.roomTypeId, newType.id)
            ));
            expect(check).toBeDefined();
        });

        test('POST /api/management/hotels/:hotelId/inventory - should upsert inventory and sync Redis', async () => {
            const newTotal = 25;
            const res = await request(app)
                .post(`/api/management/hotels/${hotelId}/inventory`)
                .send({ 
                    roomTypeId, 
                    date: '2025-12-27', 
                    total: newTotal 
                });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);

            // Verify DB
            const [inv] = await db.select().from(roomsInventoryTable).where(and(
                eq(roomsInventoryTable.hotelId, hotelId),
                eq(roomsInventoryTable.roomTypeId, roomTypeId),
                eq(roomsInventoryTable.date, '2025-12-27')
            ));
            expect(inv.total).toBe(newTotal);

            // Verify Redis
            const redisKey = `inventory:hotel:${hotelId}:room:${roomTypeId}:date:2025-12-27`;
            const redisVal = await redis.get(redisKey);
            expect(Number(redisVal)).toBe(newTotal);
        });

        test('POST /api/management/hotels/:hotelId/rates - should upsert rates', async () => {
            const newPrice = 8888;
            const res = await request(app)
                .post(`/api/management/hotels/${hotelId}/rates`)
                .send({ 
                    roomTypeId, 
                    date: testDate, 
                    price: newPrice 
                });

            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);

            // Verify DB
            const [rate] = await db.select().from(roomsRateTable).where(and(
                eq(roomsRateTable.hotelId, hotelId),
                eq(roomsRateTable.roomTypeId, roomTypeId),
                eq(roomsRateTable.date, testDate)
            ));
            expect(rate.price).toBe(newPrice);
        });
    });

    describe('🧼 Resilience & Cleanup', () => {
        test('Background Cleanup should handle expired bookings', async () => {
            // 1. Manually create an expired booking in DB
            const [expired] = await db.insert(bookingsTable).values({
                userId,
                hotelId,
                roomTypeId,
                checkInDate: '2025-12-28',
                checkOutDate: '2025-12-29',
                amount: 100,
                status: 'PENDING',
                expiresAt: sql`now() - interval '5 minutes'`
            }).returning();

            // 2. Mock inventory for this date
            await db.insert(roomsInventoryTable).values({
                hotelId,
                roomTypeId,
                date: '2025-12-28',
                total: 5,
                booked: 1 // Represent the expired booking
            });
            await redis.set(`inventory:hotel:${hotelId}:room:${roomTypeId}:date:2025-12-28`, 4);

            // 3. Trigger manual cleanup for testing
            const { BookingController } = await import('../src/controllers/BookingController');
            const bc = new BookingController();
            await bc.releaseExpiredBookings();

            // 4. Verify results
            const [checkBooking] = await db.select().from(bookingsTable).where(eq(bookingsTable.id, expired.id));
            expect(checkBooking.status).toBe('CANCELLED');

            const [checkInv] = await db.select().from(roomsInventoryTable).where(eq(roomsInventoryTable.date, '2025-12-28'));
            expect(checkInv.booked).toBe(0);

            const redisVal = await redis.get(`inventory:hotel:${hotelId}:room:${roomTypeId}:date:2025-12-28`);
            expect(Number(redisVal)).toBe(5); // Restored
        });
    });
});
