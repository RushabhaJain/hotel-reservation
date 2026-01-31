import { app } from './app';
import { redis } from './lock/index';
import { env } from './config/env';
import { client as dbClient } from './db/index';
import { reservationBatcher } from './services/ReservationBatcher';
import { Server } from 'http';

let server: Server;

const start = async () => {
    try {
        // 1. Test Redis connection
        await redis.ping();
        console.log('✅ Redis connected');

        // 2. Initialize Controllers & Workers
        const { BookingController } = await import('./controllers/BookingController');
        const bookingController = new BookingController();
        
        // Background Reconciliation: Run every 5 minutes
        bookingController.startReconciliationWorker(300000);

        // Background Cleanup: Run every 60 seconds
        const cleanupInterval = setInterval(() => {
            console.log('🧹 Background Cleanup starting...');
            bookingController.releaseExpiredBookings().catch(err => {
                console.error('❌ Background Cleanup failed:', err);
            });
        }, 60000);

        // 3. Start Server
        server = app.listen(env.PORT, () => {
            console.log(`🚀 Server running on http://localhost:${env.PORT} [${env.NODE_ENV}]`);
            console.log(`🔌 Strategy: ${env.RESERVATION_STRATEGY}`);
        });

        // 4. Graceful Shutdown
        const gracefulShutdown = async (signal: string) => {
            console.log(`\n🛑 Received ${signal}. Starting graceful shutdown...`);
            
            clearInterval(cleanupInterval);
            reservationBatcher.shutdown();

            if (server) {
                server.close(() => {
                    console.log('📡 HTTP server closed.');
                });
            }

            try {
                await dbClient.end();
                console.log('🐘 Database connection closed.');
            } catch (err) {
                console.error('❌ Error closing database connection:', err);
            }

            process.exit(0);
        };

        process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
        process.on('SIGINT', () => gracefulShutdown('SIGINT'));

    } catch (err) {
        console.error('❌ Startup failed:', err);
        process.exit(1);
    }
};

start();