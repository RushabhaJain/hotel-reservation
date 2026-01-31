# 🏩 High-Performance Hotel Reservation API

A production-grade, ultra-scalable reservation system designed to handle thousands of concurrent booking requests while maintaining 100% data consistency.

This project serves as a showcase for **database concurrency strategies**, ranging from traditional locking to advanced **request batching** with Redis semaphores.

---

## 🚀 Performance Snapshot
Through intensive load testing with **100 concurrent connections**, we achieved a **~12x throughput increase** over traditional database locking.

| Strategy | Throughput (Req/Sec) | Avg Latency | p99 Latency | Scale |
| :--- | :--- | :--- | :--- | :--- |
| **Pessimistic Locking** | 37.38 | 2,598 ms | 7,607 ms | 1x (Stable) |
| **Optimistic Locking** | 111.35 | 889 ms | 4,740 ms | 3x Faster |
| **CTE (Single Roundtrip)** | 299.50 | 332 ms | 773 ms | 8x Faster |
| **Redis Hybrid (Batcher)** | **421.93** | **236 ms** | **514 ms** | **12x Faster** |

---

## 🏗️ Architecture & Strategies: The Deep Dive

This project is a laboratory for exploring how distributed systems handle **heavy write contention**. Below is a detailed breakdown of each strategy, their internal mechanics, and their trade-offs.

---

### 1. Redis Hybrid (The Production Choice) 🏆
**Mechanism**:
- **Availability Check**: Uses Redis `DECR` (atomic decrement) as a distributed semaphore. This is O(1) and ultra-fast.
- **Request Batching**: Instead of individual DB writes, requests are queued in a Node.js `ReservationBatcher`.
- **Batch Commits**: Every 50ms (or 50 requests), the batcher flushes a single `INSERT` for all bookings and one bulk `UPDATE` for inventory.
- **Lazy Cleanup**: Expired bookings are released by a background worker + "on-next-reservation" check, restoring both Redis and DB capacity.

**Why use it?**:
- To decouple user-facing latency from database disk I/O.
- To handle massive "Flash Sale" style spikes where 10,000 users hit one room.

**Interview Insights**:
- **Response Safety**: Users ONLY get a `200 OK` after the batch has successfully committed to the DB.

**Core SQL (Batched)**:
```sql
-- Finalized in one transaction by ReservationBatcher
INSERT INTO bookings_table (user_id, hotel_id, room_type_id, check_in_date, check_out_date, amount, status)
VALUES ($1, $2, $3, $4, $5, $6, 'PENDING'), ($7, $8, $9, $10, $11, $12, 'PENDING'), ...;

UPDATE rooms_inventory_table 
SET booked = booked + $delta 
WHERE hotel_id = $hotelId AND room_type_id = $roomTypeId AND date = $date;
```

---

### 2. CTE Strategy (The SQL Performance Champion) ⚡
**Mechanism**:
Uses a single, complex PostgreSQL query with Common Table Expressions (CTEs) to perform:
1.  **Check**: `SELECT` current capacity.
2.  **Lock**: `UPDATE` row with `booked = booked + 1`.
3.  **Insert**: `INSERT` into `bookings` if (and only if) the update affected a row.
4.  **Return**: The new `booking_id`.

**Why use it?**:
- Eliminates application-to-database roundtrips (N+1 networking lag).
- The database is the single source of truth; no cache to get out of sync.

**Interview Insights**:
- **Failure Handling**: If zero rows are updated (sold out), the `INSERT` CTE receives zero input and doesn't run, returning an empty result which the API maps to a `409 Conflict`.

**Core SQL (The Master Query)**:
```sql
WITH availability_check AS (
  UPDATE rooms_inventory_table
  SET booked = booked + 1
  WHERE hotel_id = $1 
    AND room_type_id = $2 
    AND date = $3 
    AND booked < total  -- The Atomic Guard
  RETURNING id
)
INSERT INTO bookings_table (user_id, hotel_id, room_type_id, check_in_date, check_out_date, amount, status)
SELECT $4, $1, $2, $3, $5, $6, 'PENDING'
FROM availability_check  -- Only runs if UPDATE returned a row
RETURNING id;
```

---

### 3. Optimistic Locking (The Concurrent Workhorse) 🐎
**Mechanism**:
- Does **not** hold locks while the user is "thinking".
- At the moment of writing, it executes: `UPDATE inventory SET booked = booked + 1 WHERE booked < total AND id = ...`
- If the database returns `0 rows updated`, it means someone else took the last room in the millisecond between our check and our write.

**Why use it?**:
- Best for "low to medium" contention environments where conflicts are rare.
- Prevents database deadlocks entirely.

**Interview Insights**:
- **Version vs. State**: While many use a `version` column, this system uses **State-Based Optimistic Locking** (checking the `booked` count directly in the `WHERE` clause).

**Core SQL**:
```sql
-- Step 1: SELECT (Application level check, no lock)
-- Step 2: UPDATE (The race check)
UPDATE rooms_inventory_table
SET booked = booked + 1
WHERE hotel_id = $1 
  AND room_type_id = $2 
  AND date = $3 
  AND booked < total; -- Only update if space still exists

-- If rows_affected == 0, return 409 Conflict
```

---

### 4. Pessimistic Locking (The Fortress) 🛡️
**Mechanism**:
- Executes `SELECT ... FOR UPDATE` on the inventory row.
- This tells PostgreSQL: "Stop everyone else. They must wait behind me until I am finished."
- Safe but strictly sequential.

**Why use it?**:
- Use ONLY when 100% safety is required and traffic is low.
- Guaranteed to never overbook, even without fancy constraints.

**Interview Insights**:
- **The Contention Wall**: In our benchmarks, this topped out at 37 RPS. The database spent more time managing the "lock queue" than actually writing data.

**Core SQL**:
```sql
BEGIN;
-- Hold the lock for the entire transaction duration
SELECT * FROM rooms_inventory_table 
WHERE hotel_id = $1 AND room_type_id = $2 AND date = $3 
FOR UPDATE; 

-- Perform business logic check in app code...
-- If valid:
UPDATE rooms_inventory_table SET booked = booked + 1 WHERE ...;
INSERT INTO bookings_table ...;
COMMIT;
```

---

## 🧼 Management & Operations (Admin)

To support the reservation engine, the system includes production-grade management APIs:
- **Room Upserts**: Dynamically add room-hotel pairings.
- **Inventory Control**: Set capacity for specific dates. **Automatically syncs to Redis** immediately to prevent stale cache entries.
- **Pricing Engine**: Manage sliding-scale pricing for specific dates using unique constraints for conflict resolution.

---

## 🎤 Interview Guide: Frequently Asked Questions

**Q: How do you handle the "Double Release" race condition in lazy cleanup?**
**A**: We use a state-transition check in SQL: `UPDATE bookings SET status = 'CANCELLED' WHERE id = ... AND status = 'PENDING'`. Even if two workers try to release the same booking simultaneously, only one will succeed in changing the status. We then increment inventory ONLY if the update affected 1 row.

**SQL Guard**:
```sql
-- Atomic transition ensures we never release inventory twice
WITH cancelled_booking AS (
  UPDATE bookings_table 
  SET status = 'CANCELLED' 
  WHERE id = $1 AND status = 'PENDING' 
  RETURNING hotel_id, room_type_id, check_in_date
)
UPDATE rooms_inventory_table i
SET booked = booked - 1
FROM cancelled_booking c
WHERE i.hotel_id = c.hotel_id 
  AND i.room_type_id = c.room_type_id 
  AND i.date = c.check_in_date;
```

**Q: Why use Redis if the database has a `CHECK` constraint?**
**A**: Redis acts as a "Fast Reject" layer. Database constraints are safe but expensive to hit 10,000 times per second. Redis allows us to drop 99% of "Sold Out" traffic at the edge without putting any load on our persistent storage.

**Q: What is the "Commit Race" and how did you solve it?**
**A**: In a batched system, if a user gets a success response before the background batch commits, and then the batch fails, the user is lied to. We solved this by using **deferred resolution**: the `reserveRoom` endpoint awaits a Promise that is only resolved by the `ReservationBatcher` *after* the `DB.commit()` call.

---

## 📊 Detailed Benchmark Results
Generated via `npm run test:benchmark` (100 Concurrent Connections):

| Strategy | Throughput (Req/Sec) | Avg Latency (ms) | p99 Latency (ms) |
| :--- | :--- | :--- | :--- |
| **Pessimistic** | 37.38 | 2,598 | 7,607 |
| **Optimistic** | 111.35 | 889 | 4,740 |
| **CTE** | 299.50 | 332 | 773 |
| **Redis Hybrid** | **421.93** | **236** | **514** |
