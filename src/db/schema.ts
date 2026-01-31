import { integer, pgTable, serial, text, varchar, date, timestamp, pgEnum, index, uniqueIndex } from 'drizzle-orm/pg-core';

export const usersTable = pgTable('users_table', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 50 }).notNull(),
  email: varchar('email', { length: 50 }).notNull().unique(),
});

export const hotelsTable = pgTable('hotels_table', {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 50 }).notNull(),
    city: varchar('city', { length: 50 }).notNull(),
});

export const roomsTypeTable = pgTable('rooms_type_table', {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 50 }).notNull(),
    description: text('description').notNull(),
});

export const roomsTable = pgTable('rooms_table', {
    id: serial('id').primaryKey(),
    hotelId: integer('hotel_id')
        .notNull()
        .references(() => hotelsTable.id, { onDelete: 'cascade' }),
    roomTypeId: integer('room_type_id')
        .notNull()
        .references(() => roomsTypeTable.id, { onDelete: 'cascade' }),
});

export const roomsInventoryTable = pgTable('rooms_inventory_table', {
    id: serial('id').primaryKey(),
    roomTypeId: integer('room_type_id')
        .notNull()
        .references(() => roomsTypeTable.id, { onDelete: 'cascade' }),
    hotelId: integer('hotel_id')
        .notNull()
        .references(() => hotelsTable.id, { onDelete: 'cascade' }),
    total: integer('total').notNull(),
    booked: integer('booked').notNull(),
    date: date('date').notNull()
}, (table) => {
    return {
        hotelRoomDateIdx: index('hotel_room_date_idx').on(table.hotelId, table.roomTypeId, table.date),
        hotelRoomDateUnique: uniqueIndex('hotel_room_date_uniq').on(table.hotelId, table.roomTypeId, table.date),
    }
});

export const roomsRateTable = pgTable('rooms_rate_table', {
    id: serial('id').primaryKey(),
    roomTypeId: integer('room_type_id')
        .notNull()
        .references(() => roomsTypeTable.id, { onDelete: 'cascade' }),
    hotelId: integer('hotel_id')
        .notNull()
        .references(() => hotelsTable.id, { onDelete: 'cascade' }),
    price: integer('price').notNull(),
    date: date('date').notNull(),
}, (table) => {
    return {
        hotelRoomRateUnique: uniqueIndex('hotel_room_rate_uniq').on(table.hotelId, table.roomTypeId, table.date),
    }
});

// Enum for booking status
export const bookingStatusEnum = pgEnum('booking_status', ['PENDING', 'CONFIRMED', 'CANCELLED']);

export const bookingsTable = pgTable('bookings_table', {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
        .notNull()
        .references(() => usersTable.id, { onDelete: 'cascade' }),
    roomTypeId: integer('room_type_id')
        .notNull()
        .references(() => roomsTypeTable.id, { onDelete: 'cascade' }),
    hotelId: integer('hotel_id')
        .notNull()
        .references(() => hotelsTable.id, { onDelete: 'cascade' }),
    checkInDate: date('check_in_date').notNull(),
    checkOutDate: date('check_out_date').notNull(),
    amount: integer('amount').notNull(),
    status: bookingStatusEnum('status').notNull(),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow()
}, (table) => {
    return {
        statusExpiryIdx: index('status_expiry_idx').on(table.status, table.expiresAt),
    }
});