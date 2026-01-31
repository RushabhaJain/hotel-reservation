import { IReservationStrategy } from './IReservationStrategy';
import { CreateBookingDTO, ReservationResult } from '../types';
import { redis } from '../lock/index';
import { db } from '../db/index';
import { eq, and, sql } from 'drizzle-orm';
import { BookingRepository } from '../repositories/BookingRepository';
import { InventoryRepository } from '../repositories/InventoryRepository';

const ATOMIC_BOOKING_SCRIPT = `
  local keys = KEYS
  for i, key in ipairs(keys) do
    local val = tonumber(redis.call('get', key) or 0)
    if val <= 0 then return 0 end
  end
  for i, key in ipairs(keys) do
    redis.call('decr', key)
  end
  return 1
`;

export class RedisHybridStrategy implements IReservationStrategy {
  private bookingRepo: BookingRepository;
  private inventoryRepo: InventoryRepository;

  constructor() {
    this.bookingRepo = new BookingRepository();
    this.inventoryRepo = new InventoryRepository();
  }

  async reserve(data: CreateBookingDTO): Promise<ReservationResult> {
    // Calculate Dates
    const start = new Date(data.checkInDate);
    const end = new Date(data.checkOutDate);
    const datesToCheck: string[] = [];
    for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
        datesToCheck.push(d.toISOString().split('T')[0]);
    }

    if (datesToCheck.length === 0) {
        return { success: false, error: 'Invalid date range' };
    }

    // 1. Prepare Redis Keys
    const redisKeys = datesToCheck.map(date => 
        `inventory:hotel:${data.hotelId}:room:${data.roomTypeId}:date:${date}`
    );

    // 2. Redis Atomic Check
    try {
        const redisResult = await redis.eval(ATOMIC_BOOKING_SCRIPT, redisKeys, []);
        if (redisResult !== 1) {
            return { success: false, error: 'No rooms available (Redis)' };
        }
    } catch (ex) {
         console.warn('Redis error, falling back to DB', ex);
         // Fallback logic could be complex, for now proceeding to DB hoping it catches it.
         // In production, we might want to hard fail or use a circuit breaker.
    }

    // 3. DB Sync via Batcher
    try {
        const { reservationBatcher } = await import('../services/ReservationBatcher');
        const batchResult = await reservationBatcher.add(data);
        return batchResult;

    } catch (batchErr: any) {
        // 4. Compensation
        console.error('Batch DB Sync failed, rolling back Redis:', batchErr);
        const rollbackScript = `for i, k in ipairs(KEYS) do redis.call('incr', k) end`;
        await redis.eval(rollbackScript, redisKeys, []);
        
        return { success: false, error: batchErr.message || 'Batch sync failed' };
    }
  }
}
