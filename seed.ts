import { config } from 'dotenv';
import { db } from './src/db/index';
import {
  hotelsTable,
  roomsTypeTable,
  roomsTable,
  roomsInventoryTable,
  roomsRateTable,
  usersTable,
} from './src/db/schema';

config({ path: '.env' });

async function seed() {
  console.log('🌱 Starting database seeding...');

  try {
    // 0. Create Users
    console.log('👥 Generating 100 users...');
    const users = Array.from({ length: 100 }).map((_, i) => ({
      name: `User ${i + 1}`,
      email: `user${i + 1}@example.com`,
    }));
    await db.insert(usersTable).values(users).onConflictDoNothing();
    console.log('✅ Users seeded');

    // Helper function to get date for next N days
    const getDateOffset = (daysFromToday: number): string => {
      const date = new Date();
      date.setDate(date.getDate() + daysFromToday);
      return date.toISOString().split('T')[0]; // YYYY-MM-DD format
    };

    // 1. Create Room Types (3 types)
    console.log('📋 Creating room types...');
    const [standardType, deluxeType, suiteType] = await db
      .insert(roomsTypeTable)
      .values([
        {
          name: 'Standard',
          description: 'Comfortable room with essential amenities, perfect for budget travelers',
        },
        {
          name: 'Deluxe',
          description: 'Spacious room with premium amenities and city view',
        },
        {
          name: 'Suite',
          description: 'Luxurious suite with separate living area and premium facilities',
        },
      ])
      .returning();

    console.log(`✅ Created ${3} room types`);

    // 2. Create Hotels (2 hotels)
    console.log('🏨 Creating hotels...');
    const [hotel1, hotel2] = await db
      .insert(hotelsTable)
      .values([
        {
          name: 'Grand Plaza Hotel',
          city: 'Mumbai',
        },
        {
          name: 'Sunset Resort & Spa',
          city: 'Goa',
        },
      ])
      .returning();

    console.log(`✅ Created ${2} hotels`);

    // 3. Create Rooms (10 rooms per hotel)
    console.log('🚪 Creating rooms...');
    
    // Hotel 1: 4 Standard, 4 Deluxe, 2 Suite (total 10)
    const hotel1Rooms = [
      ...Array(4).fill({ hotelId: hotel1.id, roomTypeId: standardType.id }),
      ...Array(4).fill({ hotelId: hotel1.id, roomTypeId: deluxeType.id }),
      ...Array(2).fill({ hotelId: hotel1.id, roomTypeId: suiteType.id }),
    ];

    // Hotel 2: 3 Standard, 5 Deluxe, 2 Suite (total 10)
    const hotel2Rooms = [
      ...Array(3).fill({ hotelId: hotel2.id, roomTypeId: standardType.id }),
      ...Array(5).fill({ hotelId: hotel2.id, roomTypeId: deluxeType.id }),
      ...Array(2).fill({ hotelId: hotel2.id, roomTypeId: suiteType.id }),
    ];

    await db.insert(roomsTable).values([...hotel1Rooms, ...hotel2Rooms]);
    console.log(`✅ Created ${20} rooms (10 per hotel)`);

    // 4. Create Room Rates for next 10 days
    console.log('💰 Creating room rates for next 10 days...');
    
    // Base prices (in INR)
    const basePrices = {
      [standardType.id]: 2000,
      [deluxeType.id]: 4000,
      [suiteType.id]: 8000,
    };

    const rateRecords = [];
    for (let day = 0; day < 10; day++) {
      const dateStr = getDateOffset(day);
      
      // Weekend pricing (Friday, Saturday = +30%)
      const date = new Date(dateStr);
      const dayOfWeek = date.getDay();
      const isWeekend = dayOfWeek === 5 || dayOfWeek === 6;
      const multiplier = isWeekend ? 1.3 : 1.0;

      // Create rates for each room type
      for (const roomType of [standardType, deluxeType, suiteType]) {
        const basePrice = basePrices[roomType.id];
        const finalPrice = Math.round(basePrice * multiplier);
        
        rateRecords.push({
          roomTypeId: roomType.id,
          hotelId: hotel1.id, // Assuming rates are same for both for simplicity, or we should loop hotels
          price: finalPrice,
          date: dateStr,
        });
        // We really should loop hotels for rates too if we added the column.
        // Let's just add for hotel 1 and 2 roughly.
      }
    }
    
    // Let's rewrite the rate generation properly for both hotels
    const rateRecordsNew = [];
    for (let day = 0; day < 10; day++) {
        const dateStr = getDateOffset(day);
        const date = new Date(dateStr);
        const isWeekend = date.getDay() === 5 || date.getDay() === 6;
        const multiplier = isWeekend ? 1.3 : 1.0;
        
        for (const hotel of [hotel1, hotel2]) {
             for (const roomType of [standardType, deluxeType, suiteType]) {
                const basePrice = basePrices[roomType.id];
                rateRecordsNew.push({
                    roomTypeId: roomType.id,
                    hotelId: hotel.id,
                    price: Math.round(basePrice * multiplier),
                    date: dateStr,
                });
             }
        }
    }
    
    await db.insert(roomsRateTable).values(rateRecordsNew);
    console.log(`✅ Created ${rateRecordsNew.length} rate records`);

    // 5. Create Room Inventory for next 10 days
    console.log('📊 Creating room inventory for next 10 days...');
    
    // Inventory counts per hotel
    const hotel1Inventory = {
      [standardType.id]: 4,
      [deluxeType.id]: 4,
      [suiteType.id]: 2,
    };

    const hotel2Inventory = {
      [standardType.id]: 3,
      [deluxeType.id]: 5,
      [suiteType.id]: 2,
    };

    const inventoryRecords = [];
    for (let day = 0; day < 10; day++) {
      const dateStr = getDateOffset(day);
      
      // Random bookings (0-50% occupancy for demonstration)
      for (const roomType of [standardType, deluxeType, suiteType]) {
        // Hotel 1 inventory
        const hotel1Total = hotel1Inventory[roomType.id];
        const hotel1Booked = Math.floor(Math.random() * (hotel1Total / 2));
        
        inventoryRecords.push({
          roomTypeId: roomType.id,
          hotelId: hotel1.id,
          total: hotel1Total,
          booked: hotel1Booked,
          date: dateStr,
        });

        // Hotel 2 inventory
        const hotel2Total = hotel2Inventory[roomType.id];
        const hotel2Booked = Math.floor(Math.random() * (hotel2Total / 2));
        
        inventoryRecords.push({
          roomTypeId: roomType.id,
          hotelId: hotel2.id,
          total: hotel2Total,
          booked: hotel2Booked,
          date: dateStr,
        });
      }
    }

    await db.insert(roomsInventoryTable).values(inventoryRecords);
    console.log(`✅ Created ${inventoryRecords.length} inventory records`);

    console.log('\n🎉 Database seeding completed successfully!');
    console.log('\n📊 Summary:');
    console.log(`   - Hotels: 2`);
    console.log(`   - Room Types: 3`);
    console.log(`   - Total Rooms: 20 (10 per hotel)`);
    console.log(`   - Hotel 1 (Grand Plaza): 4 Standard, 4 Deluxe, 2 Suite`);
    console.log(`   - Hotel 2 (Sunset Resort): 3 Standard, 5 Deluxe, 2 Suite`);
    console.log(`   - Rate Records: ${rateRecords.length} (next 10 days)`);
    console.log(`   - Inventory Records: ${inventoryRecords.length}`);
    console.log(`   - Weekend pricing: +30% on Fridays and Saturdays`);

  } catch (error) {
    console.error('❌ Seeding failed:', error);
    throw error;
  } finally {
    process.exit(0);
  }
}

seed();
