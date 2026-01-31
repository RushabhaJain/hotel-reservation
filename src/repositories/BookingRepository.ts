import { db } from '../db/index';
import { bookingsTable } from '../db/schema';
import { eq, lt, and, sql } from 'drizzle-orm';
import { CreateBookingDTO } from '../types';

export class BookingRepository {
  async create(bookingData: CreateBookingDTO, status: 'PENDING' | 'CONFIRMED' = 'PENDING', amount: number = 2000) {
    // Use DB time: 15 mins expiry
    const [booking] = await db.insert(bookingsTable).values({
        ...bookingData,
        amount,
        status,
        expiresAt: sql`now() + interval '15 minutes'`
    }).returning();
    
    return booking;
  }

  async findById(id: number) {
    const [booking] = await db.select().from(bookingsTable).where(eq(bookingsTable.id, id));
    return booking;
  }

  async updateStatus(id: number, status: 'CONFIRMED' | 'CANCELLED') {
    return await db.update(bookingsTable)
       .set({ status })
       .where(eq(bookingsTable.id, id))
       .returning();
  }

  async updateStatusAndCheckExpiry(id: number, status: 'CONFIRMED' | 'CANCELLED') {
    return await db.update(bookingsTable)
       .set({ status })
       .where(and(
           eq(bookingsTable.id, id),
           eq(bookingsTable.status, 'PENDING'),
           lt(sql`now()`, bookingsTable.expiresAt)
       ))
       .returning();
  }

  async cancelBookings(ids: number[]) {
    if (ids.length === 0) return [];
    return await db.update(bookingsTable)
       .set({ status: 'CANCELLED' })
       .where(and(
           sql`${bookingsTable.id} IN ${ids}`,
           eq(bookingsTable.status, 'PENDING')
       ))
       .returning();
  }

  async findExpiredPendingBookings() {
     return await db.select()
        .from(bookingsTable)
        .where(and(
            eq(bookingsTable.status, 'PENDING'),
            lt(bookingsTable.expiresAt, sql`now()`)
        ));
  }
}
