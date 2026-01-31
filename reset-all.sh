#!/bin/bash

echo "🔄 starting full reset..."

# 1. wipe database
echo "🗑️  resetting database..."
npx tsx reset-db.ts

# 2. push schema
echo "📦 pushing schema..."
# accepting potential data loss warning since we just wiped it
# trying to pipe 'yes' in case of prompt, though reset-db should make it empty
yes | npm run db:push

# 3. seed master data
echo "🌱 seeding master data..."
npm run db:seed

# 4. seed users
echo "👥 seeding users..."
npm run db:seed:users

echo "✅ reset complete!"
