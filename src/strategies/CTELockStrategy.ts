import { CreateBookingDTO, ReservationResult } from '../types';
import { IReservationStrategy } from './IReservationStrategy';
import { db } from '../db/index';
import { roomsInventoryTable, bookingsTable } from '../db/schema';
import { sql } from 'drizzle-orm';

/**
 * CTE-BASED SINGLE ROUNDTRIP STRATEGY
 * 
 * Logic:
 * Uses a single SQL command with Common Table Expressions (CTE) to:
 * 1. Atomically update inventory (with occupancy check).
 * 2. Join the update result with an INSERT into the bookings table.
 * 
 * Pros: ZERO network roundtrips between checking and inserting. Highly efficient for remote DBs.
 * Cons: Complex SQL, harder to debug than standard ORM code.
 */
export class CTELockStrategy implements IReservationStrategy {
  async reserve(data: CreateBookingDTO): Promise<ReservationResult> {
    const datesToCheck: string[] = [];
    let curr = new Date(data.checkInDate);
    const end = new Date(data.checkOutDate);
    while (curr < end) {
      datesToCheck.push(new Date(curr).toISOString().split('T')[0]);
      curr.setDate(curr.getDate() + 1);
    }

    try {
      // THE CTE QUERY: Check, Lock, and Insert in one pulse.
      // Postgres ensures this entire block is atomic.
      const query = sql`
        WITH inventory_update AS (
          UPDATE ${roomsInventoryTable}
          SET booked = booked + 1
          WHERE ${roomsInventoryTable.hotelId} = ${data.hotelId}
            AND ${roomsInventoryTable.roomTypeId} = ${data.roomTypeId}
            AND ${roomsInventoryTable.date} IN ${datesToCheck}
            AND ${roomsInventoryTable.booked} < ${roomsInventoryTable.total}
          RETURNING 1
        ),
        inserted_booking AS (
          INSERT INTO ${bookingsTable} (
            user_id, hotel_id, room_type_id, check_in_date, check_out_date, amount, status, expires_at
          )
          SELECT ${data.userId}, ${data.hotelId}, ${data.roomTypeId}, ${data.checkInDate}, ${data.checkOutDate}, 2000, 'PENDING', now() + interval '15 minutes'
          WHERE (SELECT count(*) FROM inventory_update) = ${datesToCheck.length}
          RETURNING id
        )
        SELECT id FROM inserted_booking;
      `;

      const result = await db.execute(query);
      
      // result is an array of rows. If no booking was inserted, the array is empty.
      if (result.length === 0) {
        return { success: false, error: 'Capacity exceeded or partial availability (CTE guard triggered)' };
      }

      return { success: true, bookingId: result[0].id as number };

    } catch (err: any) {
      console.error('CTE sync failed:', err.message);
      return { success: false, error: err.message || 'CTE strategy failed' };
    }
  }
}
