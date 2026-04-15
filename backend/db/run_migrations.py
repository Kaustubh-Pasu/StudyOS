#!/usr/bin/env python3
"""
Run all SQL migration files in backend/db/migrations/ in numeric order.

Usage (from repo root or backend/ or backend/db/):
    python backend/db/run_migrations.py
    python backend/db/run_migrations.py --dry-run

Requires: DATABASE_URL set in backend/.env or as an environment variable.
"""

import asyncio
import argparse
import os
import sys
from pathlib import Path

import asyncpg
from dotenv import load_dotenv

# Load .env from backend/ directory regardless of where script is run from
script_dir = Path(__file__).parent  # backend/db/
env_path = script_dir.parent / ".env"  # backend/.env
load_dotenv(env_path)

DATABASE_URL = os.environ.get("DATABASE_URL")
if not DATABASE_URL:
    print("Error: DATABASE_URL not set. Add it to backend/.env", file=sys.stderr)
    sys.exit(1)

# asyncpg needs postgresql://, not postgresql+asyncpg:// or postgres://
ASYNCPG_URL = DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://")
ASYNCPG_URL = ASYNCPG_URL.replace("postgres://", "postgresql://")


async def run_migrations(dry_run: bool = False) -> None:
    migrations_dir = script_dir / "migrations"
    sql_files = sorted(migrations_dir.glob("*.sql"))

    if not sql_files:
        print("No migration files found.")
        return

    if dry_run:
        print("DRY RUN — SQL will not be executed\n")

    conn = None
    if not dry_run:
        conn = await asyncpg.connect(ASYNCPG_URL)

    try:
        for sql_file in sql_files:
            print(f"Running {sql_file.name}...")
            sql = sql_file.read_text()
            if dry_run:
                print(sql)
                print("---")
            else:
                try:
                    await conn.execute(sql)
                    print(f"  ✓ {sql_file.name} applied")
                except Exception as e:
                    print(f"  ✗ {sql_file.name} failed: {e}", file=sys.stderr)
                    sys.exit(1)
    finally:
        if conn:
            await conn.close()

    if not dry_run:
        print("\nMigrations complete.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run StudyOS database migrations")
    parser.add_argument("--dry-run", action="store_true", help="Print SQL without executing")
    args = parser.parse_args()
    asyncio.run(run_migrations(dry_run=args.dry_run))
