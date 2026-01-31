import { Router } from 'express';
import { HotelController } from './controllers/HotelController';
import { BookingController } from './controllers/BookingController';
import { ManagementController } from './controllers/ManagementController';

export const router = Router();

const hotelController = new HotelController();
const bookingController = new BookingController();
const managementController = new ManagementController();

// --- 1. Hotels ---
router.get('/hotels', hotelController.getHotels);
router.get('/hotels/:hotelId/rooms', hotelController.getRoomTypes);

// --- 2. Bookings ---
router.post('/bookings/reserve', bookingController.reserveRoom);
router.post('/bookings/:bookingId/pay', bookingController.payBooking);

// --- 3. Management (Admin) ---
router.post('/management/hotels/:hotelId/rooms', managementController.addRoom);
router.post('/management/hotels/:hotelId/inventory', managementController.updateInventory);
router.post('/management/hotels/:hotelId/rates', managementController.updateRate);
