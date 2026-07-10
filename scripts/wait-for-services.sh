#!/bin/bash
# Wait for all Docker services to be healthy

set -e

echo "Waiting for PostgreSQL..."
until docker compose exec -T postgres pg_isready -U kodepad > /dev/null 2>&1; do
  sleep 1
done
echo "PostgreSQL is ready!"

echo "Waiting for Redis..."
until docker compose exec -T redis redis-cli ping > /dev/null 2>&1; do
  sleep 1
done
echo "Redis is ready!"

echo "All services are ready!"
