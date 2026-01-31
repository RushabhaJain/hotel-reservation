CREATE TYPE "public"."booking_status" AS ENUM('PENDING', 'CONFIRMED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "bookings_table" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" integer NOT NULL,
	"room_type_id" integer NOT NULL,
	"hotel_id" integer NOT NULL,
	"check_in_date" date NOT NULL,
	"check_out_date" date NOT NULL,
	"amount" integer NOT NULL,
	"status" "booking_status" NOT NULL,
	"expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rooms_inventory_table" ADD COLUMN "hotel_id" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "rooms_rate_table" ADD COLUMN "hotel_id" integer NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings_table" ADD CONSTRAINT "bookings_table_user_id_users_table_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings_table" ADD CONSTRAINT "bookings_table_room_type_id_rooms_type_table_id_fk" FOREIGN KEY ("room_type_id") REFERENCES "public"."rooms_type_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings_table" ADD CONSTRAINT "bookings_table_hotel_id_hotels_table_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "status_expiry_idx" ON "bookings_table" USING btree ("status","expires_at");--> statement-breakpoint
ALTER TABLE "rooms_inventory_table" ADD CONSTRAINT "rooms_inventory_table_hotel_id_hotels_table_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms_rate_table" ADD CONSTRAINT "rooms_rate_table_hotel_id_hotels_table_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hotel_room_date_idx" ON "rooms_inventory_table" USING btree ("hotel_id","room_type_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "hotel_room_date_uniq" ON "rooms_inventory_table" USING btree ("hotel_id","room_type_id","date");--> statement-breakpoint
CREATE UNIQUE INDEX "hotel_room_rate_uniq" ON "rooms_rate_table" USING btree ("hotel_id","room_type_id","date");