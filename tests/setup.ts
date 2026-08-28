import { config } from "dotenv";

config({ path: ".env", quiet: true });

// Integration tests run against a throwaway database so a test run can never touch dev
// data. Must be set before anything imports lib/db, which reads it at module load.
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://coaching:coaching@localhost:5432/coaching_test?schema=public";
process.env.PAYMENT_PROVIDER = "fake";
process.env.APP_URL = "http://localhost:3000";
