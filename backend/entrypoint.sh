#!/bin/sh
set -e

echo "Waiting for postgres..."
until python -c "
import asyncpg, asyncio, os, sys
url = os.environ['DATABASE_URL'].replace('postgresql+asyncpg://', 'postgresql://')
async def check():
    conn = await asyncpg.connect(url)
    await conn.close()
try:
    asyncio.run(check())
    sys.exit(0)
except Exception:
    sys.exit(1)
" 2>/dev/null; do
  echo "  postgres not ready, retrying in 2s..."
  sleep 2
done

echo "Running database migrations..."
python /app/backend/db/run_migrations.py

echo "Starting API server..."
exec uvicorn backend.main:app --host 0.0.0.0 --port 8000
