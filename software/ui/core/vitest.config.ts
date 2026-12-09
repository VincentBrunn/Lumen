// Task 02b B1: seed fast-check for every test file (test/setup.ts). Everything else is vitest's default.
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    setupFiles: ["./test/setup.ts"],
  },
});
