import { defineConfig } from "vitest/config";

// Undertow's own tests only. The Tessera workspace under tessera/ has its own runner (`npm test` there).
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: ["tessera/**", "node_modules/**", ".next/**"],
  },
});
