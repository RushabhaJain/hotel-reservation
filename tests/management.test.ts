import request from 'supertest';
import { app } from '../src/app';
import { db } from '../src/db';
import { hotelsTable, roomsTypeTable, roomsInventoryTable, roomsRateTable } from '../src/db/schema';
import { redis } from '../src/lock';
import { eq, and } from 'drizzle-orm';

describe('Management API Integration Tests', () => {
    let hotelId: number;
    let roomTypeId: number;
    const testDate = '2025-12-01';

    beforeAll(async () => {
        // Clean up
        await db.delete(roomsInventoryTable);
        await db.delete(roomsRateTable);

        // Seed basic data
        const [hotel] = await db.insert(hotelsTable).values({
            name: 'Management Test Hotel',
            city: 'Admin City'
        }).returning();
        hotelId = hotel.id;

        const [roomType] = await db.insert(roomsTypeTable).values({
            name: 'Executive',
            description: 'Business Suite'
        }).returning();
        roomTypeId = roomType.id;
    });

    it('POST /api/management/hotels/:hotelId/rooms - should add a room to a hotel', async () => {
        const response = await request(app)
            .post(`/api/management/hotels/${hotelId}/rooms`)
            .send({ roomTypeId });

        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);
        expect(response.body.data[0].hotelId).toBe(hotelId);
        expect(response.body.data[0].roomTypeId).toBe(roomTypeId);
    });

    it('POST /api/management/hotels/:hotelId/inventory - should upsert inventory and sync Redis', async () => {
        const totalRooms = 10;
        const response = await request(app)
            .post(`/api/management/hotels/${hotelId}/inventory`)
            .send({ roomTypeId, date: testDate, total: totalRooms });

        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);

        // Verify DB
        const [inv] = await db.select().from(roomsInventoryTable).where(and(
            eq(roomsInventoryTable.hotelId, hotelId),
            eq(roomsInventoryTable.roomTypeId, roomTypeId),
            eq(roomsInventoryTable.date, testDate)
        ));
        expect(inv.total).toBe(totalRooms);

        // Verify Redis
        const redisKey = `inventory:hotel:${hotelId}:room:${roomTypeId}:date:${testDate}`;
        const redisVal = await redis.get(redisKey);
        expect(Number(redisVal)).toBe(totalRooms);
    });

    it('POST /api/management/hotels/:hotelId/rates - should upsert rate', async () => {
        const price = 5000;
        const response = await request(app)
            .post(`/api/management/hotels/${hotelId}/rates`)
            .send({ roomTypeId, date: testDate, price });

        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);

        // Verify DB
        const [rate] = await db.select().from(roomsRateTable).where(and(
            eq(roomsRateTable.hotelId, hotelId),
            eq(roomsRateTable.roomTypeId, roomTypeId),
            eq(roomsRateTable.date, testDate)
        ));
        expect(rate.price).toBe(price);
    });
});
