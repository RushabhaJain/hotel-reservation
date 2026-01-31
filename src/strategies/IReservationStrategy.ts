import { CreateBookingDTO, ReservationResult } from '../types';

export interface IReservationStrategy {
  reserve(bookingData: CreateBookingDTO): Promise<ReservationResult>;
}
