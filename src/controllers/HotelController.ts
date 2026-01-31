import { Request, Response, NextFunction } from 'express';
import { HotelRepository } from '../repositories/HotelRepository';

export class HotelController {
  private hotelRepo: HotelRepository;

  constructor() {
    this.hotelRepo = new HotelRepository();
  }

  getHotels = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const hotels = await this.hotelRepo.findAll();
      res.json(hotels);
    } catch (err) {
      next(err);
    }
  };

  getRoomTypes = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { hotelId } = req.params;
      const roomTypes = await this.hotelRepo.findRoomTypes(Number(hotelId));
      res.json(roomTypes);
    } catch (err) {
      next(err);
    }
  };
}
