import { CreateBookingDTO, ReservationResult } from '../types';
import { db } from '../db/index';
import { sql, and, eq } from 'drizzle-orm';
import { env } from '../config/env';
import { bookingsTable, roomsInventoryTable } from '../db/schema';

interface BatchItem {
    data: CreateBookingDTO;
    resolve: (result: ReservationResult) => void;
    reject: (err: any) => void;
}

export class ReservationBatcher {
    private queue: BatchItem[] = [];
    private timer: NodeJS.Timeout | null = null;
    private maxBatchSize = env.BATCH_SIZE;
    private waitTimeMs = env.BATCH_TIME_MS;

    async add(data: CreateBookingDTO): Promise<ReservationResult> {
        return new Promise((resolve, reject) => {
            this.queue.push({ data, resolve, reject });
            
            if (this.queue.length >= this.maxBatchSize) {
                this.processBatch();
            } else if (!this.timer) {
                this.timer = setTimeout(() => this.processBatch(), this.waitTimeMs);
            }
        });
    }

    public shutdown() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    }

    private async processBatch() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }

        const batch = this.queue.splice(0, this.maxBatchSize);
        if (batch.length === 0) return;

        console.log(`📦 Processing batch of ${batch.length} reservations...`);

        try {
            const results = await db.transaction(async (tx) => {
                // 1. Bulk Insert Bookings
                const bookingValues = batch.map(item => ({
                    userId: item.data.userId,
                    hotelId: item.data.hotelId,
                    roomTypeId: item.data.roomTypeId,
                    checkInDate: item.data.checkInDate,
                    checkOutDate: item.data.checkOutDate,
                    amount: 2000,
                    status: 'PENDING' as const,
                    expiresAt: sql`now() + interval '15 minutes'`
                }));

                const insertedBookings = await tx.insert(bookingsTable).values(bookingValues).returning({ id: bookingsTable.id });

                // 2. Aggregate Inventory Updates
                const inventoryChanges = new Map<string, { hotelId: number, roomTypeId: number, date: string, count: number }>();

                for (const item of batch) {
                    const start = new Date(item.data.checkInDate);
                    const end = new Date(item.data.checkOutDate);
                    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
                        const dateStr = d.toISOString().split('T')[0];
                        const key = `${item.data.hotelId}:${item.data.roomTypeId}:${dateStr}`;
                        const existing = inventoryChanges.get(key) || { 
                            hotelId: item.data.hotelId, 
                            roomTypeId: item.data.roomTypeId, 
                            date: dateStr, 
                            count: 0 
                        };
                        existing.count++;
                        inventoryChanges.set(key, existing);
                    }
                }

                // 3. Perform Bulk Inventory Updates with Safety Checks
                for (const change of inventoryChanges.values()) {
                    const updateResult = await tx.update(roomsInventoryTable)
                        .set({ booked: sql`${roomsInventoryTable.booked} + ${change.count}` })
                        .where(and(
                            eq(roomsInventoryTable.hotelId, change.hotelId),
                            eq(roomsInventoryTable.roomTypeId, change.roomTypeId),
                            eq(roomsInventoryTable.date, change.date),
                            sql`${roomsInventoryTable.booked} + ${change.count} <= ${roomsInventoryTable.total}`
                        ))
                        .returning({ id: roomsInventoryTable.id });
                    
                    if (updateResult.length === 0) {
                        throw new Error(`Inventory exhausted for ${change.date} during batch commit (Discrepancy detected)`);
                    }
                }

                return insertedBookings;
            });

            // 4. ONLY RESOLVE AFTER COMMIT
            batch.forEach((item, index) => {
                item.resolve({ success: true, bookingId: results[index].id, message: 'Reserved via Batcher' });
            });

        } catch (err) {
            console.error('❌ Batch transition failed:', err);
            // 5. REJECT ALL IF COMMIT FAILS
            batch.forEach(item => item.reject(err));
        }
    }
}

export const reservationBatcher = new ReservationBatcher();
