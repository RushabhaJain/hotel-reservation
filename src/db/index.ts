import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../config/env';

export const client = postgres(env.DATABASE_URL, {
    max: 100, // Matching stress test concurrency to remove queuing bottleneck
    idle_timeout: 20,
    connect_timeout: 30
});
export const db = drizzle({ client });
