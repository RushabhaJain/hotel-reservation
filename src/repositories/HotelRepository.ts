import { db } from '../db/index';
import { hotelsTable, roomsTypeTable } from '../db/schema';
import { eq, sql } from 'drizzle-orm';

export class HotelRepository {
  async findAll() {
    return await db.select().from(hotelsTable);
  }

  async findRoomTypes(hotelId: number) {
    // In a real app, this would join with hotel-specific room mappings.
    // For now, returning all room types as per original logic.
    return await db.select({
      id: roomsTypeTable.id,
      name: roomsTypeTable.name,
      description: roomsTypeTable.description,
      price: sql<number>`0` // Placeholder
    }).from(roomsTypeTable);
  }

  async addRoom(hotelId: number, roomTypeId: number) {
    const { roomsTable } = await import('../db/schema');
    return await db.insert(roomsTable).values({
      hotelId,
      roomTypeId
    }).returning();
  }
}
