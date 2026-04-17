FROM python:3.12-slim

WORKDIR /app

# System dependencies for asyncpg (C extension) and cryptography
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libpq-dev && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy source into a `backend/` subdirectory so `from backend.xxx import ...` resolves
COPY . ./backend

RUN chmod +x /app/backend/entrypoint.sh

EXPOSE 8000
ENTRYPOINT ["/app/backend/entrypoint.sh"]
