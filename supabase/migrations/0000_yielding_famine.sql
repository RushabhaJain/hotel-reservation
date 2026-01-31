CREATE TABLE "hotels_table" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(50) NOT NULL,
	"city" varchar(50) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rooms_inventory_table" (
	"id" serial PRIMARY KEY NOT NULL,
	"room_type_id" integer NOT NULL,
	"total" integer NOT NULL,
	"booked" integer NOT NULL,
	"date" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rooms_rate_table" (
	"id" serial PRIMARY KEY NOT NULL,
	"room_type_id" integer NOT NULL,
	"price" integer NOT NULL,
	"date" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rooms_table" (
	"id" serial PRIMARY KEY NOT NULL,
	"hotel_id" integer NOT NULL,
	"room_type_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rooms_type_table" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(50) NOT NULL,
	"description" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users_table" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar(50) NOT NULL,
	"email" varchar(50) NOT NULL,
	CONSTRAINT "users_table_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "rooms_inventory_table" ADD CONSTRAINT "rooms_inventory_table_room_type_id_rooms_type_table_id_fk" FOREIGN KEY ("room_type_id") REFERENCES "public"."rooms_type_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms_rate_table" ADD CONSTRAINT "rooms_rate_table_room_type_id_rooms_type_table_id_fk" FOREIGN KEY ("room_type_id") REFERENCES "public"."rooms_type_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms_table" ADD CONSTRAINT "rooms_table_hotel_id_hotels_table_id_fk" FOREIGN KEY ("hotel_id") REFERENCES "public"."hotels_table"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms_table" ADD CONSTRAINT "rooms_table_room_type_id_rooms_type_table_id_fk" FOREIGN KEY ("room_type_id") REFERENCES "public"."rooms_type_table"("id") ON DELETE cascade ON UPDATE no action;