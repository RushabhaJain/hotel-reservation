import { db } from '../db/index';
import { roomsInventoryTable, roomsRateTable } from '../db/schema';
import { eq, and, sql } from 'drizzle-orm';
import { redis } from '../lock/index';

export class InventoryRepository {
  async updateInventory(hotelId: number, roomTypeId: number, dates: string[], delta: number) {
     if (dates.length === 0) return [];

     const conditions = [
          eq(roomsInventoryTable.hotelId, hotelId),
          eq(roomsInventoryTable.roomTypeId, roomTypeId),
          sql`${roomsInventoryTable.date} IN ${dates}`
     ];
     
     if (delta > 0) {
          conditions.push(sql`${roomsInventoryTable.booked} < ${roomsInventoryTable.total}`);
     }

     const results = await db.update(roomsInventoryTable)
       .set({ booked: sql`${roomsInventoryTable.booked} + ${delta}` })
       .where(and(...conditions))
       .returning({ id: roomsInventoryTable.id });
     
     return results;
  }

  async releaseRedisInventory(hotelId: number, roomTypeId: number, dates: string[]) {
     if (dates.length === 0) return;
     const redisKeys = dates.map(date => 
         `inventory:hotel:${hotelId}:room:${roomTypeId}:date:${date}`
     );
     
     // Optimized: Use Redis Pipeline for multiple increments
     const p = redis.pipeline();
     for (const key of redisKeys) {
         p.incr(key);
     }
     await p.exec();
  }

  async reconcileInventory() {
      console.log('🔄 Starting Redis/DB Reconciliation...');
      const inventory = await db.select().from(roomsInventoryTable);
      
      const p = redis.pipeline();
      for (const item of inventory) {
          const available = item.total - item.booked;
          const key = `inventory:hotel:${item.hotelId}:room:${item.roomTypeId}:date:${item.date}`;
          p.set(key, available);
      }
      
      await p.exec();
      console.log(`✅ Reconciled ${inventory.length} inventory records to Redis.`);
  }

  async upsertInventory(hotelId: number, roomTypeId: number, date: string, total: number) {
      // 1. DB Upsert
      const [result] = await db.insert(roomsInventoryTable)
          .values({
              hotelId,
              roomTypeId,
              date,
              total,
              booked: 0
          })
          .onConflictDoUpdate({
              target: [roomsInventoryTable.hotelId, roomsInventoryTable.roomTypeId, roomsInventoryTable.date],
              set: { total }
          })
          .returning();
      
      // 2. Sync Redis
      // Available = total - booked. For a new record, booked is 0.
      // If updating, we should ideally fetch booked, but for management 
      // where we reset total, we need to be careful.
      const available = result.total - result.booked;
      const key = `inventory:hotel:${hotelId}:room:${roomTypeId}:date:${date}`;
      await redis.set(key, available);
      
      return result;
  }

  async upsertRate(hotelId: number, roomTypeId: number, date: string, price: number) {
      const [result] = await db.insert(roomsRateTable)
          .values({
              hotelId,
              roomTypeId,
              date,
              price
          })
          .onConflictDoUpdate({
              target: [roomsRateTable.hotelId, roomsRateTable.roomTypeId, roomsRateTable.date],
              set: { price }
          })
          .returning();
      return result;
  }
}
