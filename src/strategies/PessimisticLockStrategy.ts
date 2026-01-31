import { CreateBookingDTO, ReservationResult } from '../types';
import { IReservationStrategy } from './IReservationStrategy';
import { db } from '../db/index';
import { roomsInventoryTable, bookingsTable } from '../db/schema';
import { and, eq, sql } from 'drizzle-orm';

/**
 * PESSIMISTIC LOCKING STRATEGY
 * 
 * Logic:
 * 1. Start a transaction.
 * 2. SELECT the inventory rows using FOR UPDATE. This locks the rows immediately.
 * 3. Check if availability exists while holding the locks.
 * 4. Perform the UPDATE and INSERT.
 * 5. Commit (releasing locks).
 * 
 * Pros: Absolute consistency at the DB level.
 * Cons: High contention. Requests wait in a queue for the row lock.
 */
export class PessimisticLockStrategy implements IReservationStrategy {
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
        // 1. Pessimistic Lock: SELECT FOR UPDATE
        // This stops other transactions from even reading these rows for update.
        for (const date of datesToCheck) {
          const [inventory] = await tx.select()
            .from(roomsInventoryTable)
            .where(and(
              eq(roomsInventoryTable.hotelId, data.hotelId),
              eq(roomsInventoryTable.roomTypeId, data.roomTypeId),
              eq(roomsInventoryTable.date, date)
            ))
            .for('update'); 

          if (!inventory || inventory.booked >= inventory.total) {
            throw new Error(`Room unavailable for date: ${date}`);
          }
        }

        // 2. Perform the actual update
        for (const date of datesToCheck) {
          await tx.update(roomsInventoryTable)
            .set({ booked: sql`${roomsInventoryTable.booked} + 1` })
            .where(and(
              eq(roomsInventoryTable.hotelId, data.hotelId),
              eq(roomsInventoryTable.roomTypeId, data.roomTypeId),
              eq(roomsInventoryTable.date, date)
            ));
        }

        // 3. Create the booking record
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
      console.error('Pessimistic Sync failed:', err.message);
      return { success: false, error: err.message || 'Pessimistic lock failed' };
    }
  }
}
