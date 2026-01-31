export type ReservationResult = {
  success: boolean;
  bookingId?: number;
  message?: string;
  error?: string;
};

export type CreateBookingDTO = {
  userId: number;
  hotelId: number;
  roomTypeId: number;
  checkInDate: string;
  checkOutDate: string;
};
