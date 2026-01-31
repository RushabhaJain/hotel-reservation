import { CreateBookingDTO, ReservationResult } from '../types';
import { IReservationStrategy } from './IReservationStrategy';
import { db } from '../db/index';
import { roomsInventoryTable, bookingsTable } from '../db/schema';
import { and, eq, sql } from 'drizzle-orm';

/**
 * OPTIMISTIC LOCKING STRATEGY
 * 
 * Logic:
 * 1. Start a transaction.
 * 2. Update the rows directly but include the availability condition in the WHERE clause.
 * 3. Check if the update actually affected any rows.
 * 4. If no rows were updated, it means the condition (availability) was violated between read and write.
 * 
 * Pros: No explicit locks held while "thinking". Better for low-medium contention.
 * Cons: If many people hit the same row, some will fail and need to retry.
 */
export class OptimisticLockStrategy implements IReservationStrategy {
  async reserve(data: CreateBookingDTO): Promise<ReservationResult> {
    const datesToCheck: string[] = [];
    let curr = new Date(data.checkInDate);
    const end = new Date(data.checkOutDate);
    while (curr < end) {
      datesToCheck.push(new Date(curr).toISOString().split('T')[0]);
      curr.setDate(curr.getDate() + 1);
    }

    try {
      return await db.transaction(async (tx) => {
        // 1. Conditional Update (Optimistic)
        for (const date of datesToCheck) {
          const result = await tx.update(roomsInventoryTable)
            .set({ booked: sql`${roomsInventoryTable.booked} + 1` })
            .where(and(
              eq(roomsInventoryTable.hotelId, data.hotelId),
              eq(roomsInventoryTable.roomTypeId, data.roomTypeId),
              eq(roomsInventoryTable.date, date),
              sql`${roomsInventoryTable.booked} < ${roomsInventoryTable.total}` // The Optimistic check
            ))
            .returning();
          
          if (result.length === 0) {
            throw new Error(`Sold out for date: ${date} (Optimistic check failed)`);
          }
        }

        // 2. Insert booking if all updates matched
        const [booking] = await tx.insert(bookingsTable).values({
          userId: data.userId,
          hotelId: data.hotelId,
          roomTypeId: data.roomTypeId,
          checkInDate: data.checkInDate,
          checkOutDate: data.checkOutDate,
          amount: 2000,
          status: 'PENDING',
          expiresAt: sql`now() + interval '15 minutes'`
        }).returning();

        return { success: true, bookingId: booking.id };
      });
    } catch (err: any) {
      console.error('Optimistic sync failed:', err.message);
      return { success: false, error: err.message || 'Optimistic lock failed' };
    }
  }
}
