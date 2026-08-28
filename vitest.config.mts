import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Mirrors the `@/*` alias in tsconfig.json so tests import exactly what the app does.
    alias: { "@": import.meta.dirname },
  },
  test: {
    environment: "node",
    setupFiles: ["tests/setup.ts"],
    // Integration tests share one database; parallel files would race on the same rows.
    fileParallelism: false,
    include: ["tests/**/*.test.ts"],
  },
});
