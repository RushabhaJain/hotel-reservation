import { config } from 'dotenv';
import path from 'path';

config({ path: path.join(__dirname, '../../.env') });

export const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInt(process.env.PORT || '3000', 10),
  DATABASE_URL: process.env.DATABASE_URL || '',
  UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL || '',
  UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN || '',
  RESERVATION_STRATEGY: process.env.RESERVATION_STRATEGY || 'REDIS',
  BATCH_TIME_MS: parseInt(process.env.BATCH_TIME_MS || '50', 10),
  BATCH_SIZE: parseInt(process.env.BATCH_SIZE || '50', 10),
};

if (!env.DATABASE_URL) {
  console.warn('⚠️  DATABASE_URL is not set in environment variables.');
}

if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
  console.warn('⚠️  Upstash Redis credentials are not fully set.');
}
