import autocannon from 'autocannon';
import { app } from '../src/app';
import { db } from '../src/db';
import { hotelsTable, roomsTypeTable, usersTable, roomsInventoryTable, bookingsTable } from '../src/db/schema';
import { redis } from '../src/lock';
import { sql } from 'drizzle-orm';
import { Server } from 'http';

async function setup() {
    console.log('🏗️  Setting up load test data...');
    
    // 1. Clean up
    await db.delete(bookingsTable);
    await db.delete(roomsInventoryTable);
    
    // 2. Seed Data
    const [hotel] = await db.insert(hotelsTable).values({ name: 'Load Test Hotel', city: 'Perf City' }).returning({ id: hotelsTable.id });
    const [roomType] = await db.insert(roomsTypeTable).values({ name: 'Suite', description: 'Perf Suite' }).returning({ id: roomsTypeTable.id });
    const [user] = await db.insert(usersTable).values({ name: 'Perf User', email: `perf-${Date.now()}@example.com` }).returning({ id: usersTable.id });
    
    const testDate = '2025-06-01';
    const totalRooms = 50;
    
    await db.insert(roomsInventoryTable).values({
        hotelId: hotel.id,
        roomTypeId: roomType.id,
        date: testDate,
        total: totalRooms,
        booked: 0
    });
    
    await redis.set(`inventory:hotel:${hotel.id}:room:${roomType.id}:date:${testDate}`, totalRooms);

    // 3. Force Expirations (100 bookings)
    // console.log('⏰ Seeding 100 expired bookings to test lazy cleanup...');
    // const expiredValues = [];
    // for (let i = 0; i < 100; i++) {
    //     expiredValues.push({
    //         userId: user.id,
    //         hotelId: hotel.id,
    //         roomTypeId: roomType.id,
    //         checkInDate: testDate,
    //         checkOutDate: '2025-06-02',
    //         amount: 1000,
    //         status: 'PENDING' as const,
    //         expiresAt: sql`now() - interval '1 minute'` // Already expired
    //     });
    // }
    // await db.insert(bookingsTable).values(expiredValues);
    // // Note: We DON'T decrement Redis here because we want to see the lazy cleanup handle it.
    // // But for the test to be realistic, we should have the DB 'booked' count reflect these 100.
    // await db.update(roomsInventoryTable)
    //     .set({ booked: 100 })
    //     .where(sql`hotel_id = ${hotel.id} AND room_type_id = ${roomType.id} AND date = ${testDate}`);

    return { hotelId: hotel.id, roomTypeId: roomType.id, userId: user.id, testDate };
}

async function runLoadTest(hotelId: number, roomTypeId: number, userId: number, date: string) {
    const port = 3001;
    const server: Server = app.listen(port);
    console.log(`🚀 Load test server running on port ${port}`);

    const url = `http://localhost:${port}/api/bookings/reserve`;

    const instance = autocannon({
        url,
        connections: 100, // High concurrency as requested
        duration: 40,     // Keep 40s duration
        timeout: 60,
        method: 'POST',
        headers: {
            'content-type': 'application/json'
        },
        body: JSON.stringify({
            userId,
            hotelId,
            roomTypeId,
            checkInDate: date,
            checkOutDate: '2025-06-02'
        })
    }, () => {});

    const strategy = process.env.RESERVATION_STRATEGY || 'REDIS';
    console.log(`⏱️  Running benchmark for Strategy: ${strategy}...`);

    autocannon.track(instance, { renderProgressBar: true });

    instance.on('done', (result: any) => {
        server.close();
        console.log(`\n✅ ${strategy} Benchmark Complete!`);
        
        const summary = {
            strategy,
            rps: result.requests.average,
            latencyAvg: result.latency.average,
            latencyP95: result.latency.p95,
            latencyP99: result.latency.p99,
            totalRequests: result.requests.total,
            errors: result.errors + result.non2xx
        };

        // If an output file is specified, write the results there for the orchestrator
        if (process.env.BENCHMARK_OUTPUT) {
            const fs = require('fs');
            const data = fs.existsSync(process.env.BENCHMARK_OUTPUT) 
                ? JSON.parse(fs.readFileSync(process.env.BENCHMARK_OUTPUT, 'utf8')) 
                : [];
            data.push(summary);
            fs.writeFileSync(process.env.BENCHMARK_OUTPUT, JSON.stringify(data, null, 2));
        }

        if (require.main === module) {
            console.log('📊 Results:');
            console.table({
                'Strategy': summary.strategy,
                'Req/Sec': summary.rps.toFixed(2),
                'Avg Latency (ms)': summary.latencyAvg.toFixed(2),
                'p99 Latency (ms)': summary.latencyP99,
                'Total Requests': summary.totalRequests,
                'Total Errors': summary.errors
            });
            process.exit(0);
        }
    });
}

async function main() {
    try {
        const data = await setup();
        await runLoadTest(data.hotelId, data.roomTypeId, data.userId, data.testDate);
    } catch (err) {
        console.error('💥 Fatal error:', err);
        process.exit(1);
    }
}

if (require.main === module) {
    main();
}
