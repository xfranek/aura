#!/bin/sh
set -e

if [ "$RUN_MIGRATIONS" = "true" ]; then
  echo "Running database migrations..."
  bunx drizzle-kit migrate
  echo "Migrations complete."
fi

exec "$@"
