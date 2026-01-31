import { Request, Response, NextFunction } from 'express';
import { IReservationStrategy } from '../strategies/IReservationStrategy';
import { RedisHybridStrategy } from '../strategies/RedisHybridStrategy';
import { PessimisticLockStrategy } from '../strategies/PessimisticLockStrategy';
import { OptimisticLockStrategy } from '../strategies/OptimisticLockStrategy';
import { CTELockStrategy } from '../strategies/CTELockStrategy';
import { BookingRepository } from '../repositories/BookingRepository';
import { InventoryRepository } from '../repositories/InventoryRepository';
import { CreateBookingDTO } from '../types';
import { env } from '../config/env';

export class BookingController {
  private strategy: IReservationStrategy;
  private bookingRepo: BookingRepository;
  private inventoryRepo: InventoryRepository;

  constructor() {
    // Selection based on ENV to allow easy benchmarking
    const strategyName = env.RESERVATION_STRATEGY;
    console.log(`🔌 Initializing BookingController with Strategy: ${strategyName}`);
    
    switch (strategyName.toUpperCase()) {
      case 'PESSIMISTIC':
        this.strategy = new PessimisticLockStrategy();
        break;
      case 'OPTIMISTIC':
        this.strategy = new OptimisticLockStrategy();
        break;
      case 'CTE':
        this.strategy = new CTELockStrategy();
        break;
      case 'REDIS':
      default:
        this.strategy = new RedisHybridStrategy();
        break;
    }

    this.bookingRepo = new BookingRepository();
    this.inventoryRepo = new InventoryRepository();
  }

  public startReconciliationWorker(intervalMs: number = 300000) { // Default 5 mins
      setInterval(() => {
          this.inventoryRepo.reconcileInventory().catch(err => {
              console.error('Reconciliation worker failed:', err);
          });
      }, intervalMs);
      console.log(`📡 Redis Reconciliation worker started (Interval: ${intervalMs}ms)`);
  }

  public async releaseExpiredBookings() {
      // Background Cleanup Logic - Optimized with Batching
      try {
          const expiredBookings = await this.bookingRepo.findExpiredPendingBookings();
          if (expiredBookings.length === 0) return;

          console.log(`Cleaning up ${expiredBookings.length} expired bookings...`);

          // 1. Batch Mark as CANCELLED (Atomsally)
          const bookingIds = expiredBookings.map(b => b.id);
          const cancelledBookings = await this.bookingRepo.cancelBookings(bookingIds);
          
          if (cancelledBookings.length === 0) return;

          // 2. Group Inventory Releases by (hotelId, roomTypeId)
          interface ReleaseGroup {
              hotelId: number;
              roomTypeId: number;
              dates: Set<string>;
          }
          const groups = new Map<string, ReleaseGroup>();

          for (const booking of cancelledBookings) {
              const key = `${booking.hotelId}:${booking.roomTypeId}`;
              if (!groups.has(key)) {
                  groups.set(key, { hotelId: booking.hotelId, roomTypeId: booking.roomTypeId, dates: new Set() });
              }
              
              const start = new Date(booking.checkInDate);
              const end = new Date(booking.checkOutDate);
              for (let d = new Date(start); d < end; d.setDate(d.getDate() + 1)) {
                  groups.get(key)!.dates.add(d.toISOString().split('T')[0]);
              }
          }

          // 3. Perform Batch Inventory Releases (DB + Redis)
          for (const group of groups.values()) {
              const dates = Array.from(group.dates);
              
              // DB Update (Batch for these dates)
              await this.inventoryRepo.updateInventory(
                  group.hotelId,
                  group.roomTypeId,
                  dates,
                  -1
              );

              // Redis Release (could be pipelined further if Repository supported it, but batching by group is already better)
              await this.inventoryRepo.releaseRedisInventory(
                  group.hotelId,
                  group.roomTypeId,
                  dates
              );
          }
          
          console.log(`Batch cleanup completed for ${expiredBookings.length} bookings`);
      } catch (err) {
          console.error('Failed to cleanup expired bookings:', err);
      }
  }

  reserveRoom = async (req: Request, res: Response, next: NextFunction) => {
    try {
      console.log('DEBUG: BookingController.reserveRoom called');
      
      const bookingData: CreateBookingDTO = req.body;
      
      if (!bookingData.userId || !bookingData.hotelId || !bookingData.roomTypeId || !bookingData.checkInDate || !bookingData.checkOutDate) {
         res.status(400).json({ error: 'Missing required fields' });
         return;
      }

      const result = await this.strategy.reserve(bookingData);
      
      if (result.success) {
          res.json({ status: 'PENDING', bookingId: result.bookingId, message: result.message });
      } else {
          res.status(409).json({ error: result.error });
      }

    } catch (err) {
      next(err);
    }
  };

  payBooking = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { bookingId } = req.params;
        const id = Number(bookingId);
        if (isNaN(id)) {
            res.status(400).json({ error: 'Invalid booking ID' });
            return;
        }
        const booking = await this.bookingRepo.findById(id);
        
        if (!booking) {
             res.status(404).json({ error: 'Booking not found' });
             return;
        }

        if (booking.status !== 'PENDING') {
             res.status(400).json({ error: `Booking is ${booking.status}` });
             return;
        }

        // Check expiry at DB level
        const [updatedBooking] = await this.bookingRepo.updateStatusAndCheckExpiry(booking.id, 'CONFIRMED');
        
        if (!updatedBooking) {
             res.status(400).json({ error: 'Booking expired or already confirmed' });
             return;
        }

        res.json({ status: 'CONFIRMED', message: 'Payment successful' });

    } catch (err) {
        next(err);
    }
  };
}
