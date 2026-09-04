#!/bin/sh
# Applies committed migrations, then runs whatever CMD was given — normally `node server.js`,
# but also `docker compose run --rm web <anything>` for the seed or a one-off script. Migrating
# first there too is deliberate: any of those should run against an up-to-date schema, and
# `prisma migrate deploy` is a no-op when there is nothing pending.
set -e

echo "Applying database migrations..."
npx prisma migrate deploy

exec "$@"
