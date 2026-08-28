#!/bin/bash
# Runs once, on first initialisation of the data volume.
#
# The integration tests need their own database so a test run can never touch development
# data. Creating it here means `docker compose up -d db` is the only setup step.
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<-SQL
  CREATE DATABASE ${POSTGRES_DB}_test OWNER ${POSTGRES_USER};
SQL

echo "created database ${POSTGRES_DB}_test"
