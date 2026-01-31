import { Request, Response, NextFunction } from 'express';
import { HotelRepository } from '../repositories/HotelRepository';
import { InventoryRepository } from '../repositories/InventoryRepository';

export class ManagementController {
    private hotelRepo: HotelRepository;
    private inventoryRepo: InventoryRepository;

    constructor() {
        this.hotelRepo = new HotelRepository();
        this.inventoryRepo = new InventoryRepository();
    }

    addRoom = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const { hotelId } = req.params;
            const { roomTypeId } = req.body;

            if (!roomTypeId) {
                res.status(400).json({ error: 'Missing roomTypeId' });
                return;
            }

            const result = await this.hotelRepo.addRoom(Number(hotelId), Number(roomTypeId));
            res.json({ success: true, data: result });
        } catch (err) {
            next(err);
        }
    };

    updateInventory = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const { hotelId } = req.params;
            const { roomTypeId, date, total } = req.body;

            if (!roomTypeId || !date || total === undefined) {
                res.status(400).json({ error: 'Missing required fields (roomTypeId, date, total)' });
                return;
            }

            const result = await this.inventoryRepo.upsertInventory(
                Number(hotelId), 
                Number(roomTypeId), 
                date, 
                Number(total)
            );
            res.json({ success: true, data: result });
        } catch (err) {
            next(err);
        }
    };

    updateRate = async (req: Request, res: Response, next: NextFunction) => {
        try {
            const { hotelId } = req.params;
            const { roomTypeId, date, price } = req.body;

            if (!roomTypeId || !date || price === undefined) {
                res.status(400).json({ error: 'Missing required fields (roomTypeId, date, price)' });
                return;
            }

            const result = await this.inventoryRepo.upsertRate(
                Number(hotelId), 
                Number(roomTypeId), 
                date, 
                Number(price)
            );
            res.json({ success: true, data: result });
        } catch (err) {
            next(err);
        }
    };
}
