import { defineConfig } from 'vitest/config';
// Field Map is a standalone package with its own lockfile and CI job (.github/workflows/field-map.yml),
// so the monorepo's test run leaves it alone.
export default defineConfig({ test: { include: ['packages/*/test/**/*.test.ts'], exclude: ['packages/field-map/**', '**/node_modules/**'], testTimeout: 30000 } });
