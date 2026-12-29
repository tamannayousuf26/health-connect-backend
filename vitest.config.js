import { defineConfig } from 'vitest/config';

// Tests delete all rows, so they must never use the DATABASE_URL from .env.
const testDb = process.env.TEST_DATABASE_URL || 'postgresql://postgres:test@127.0.0.1:55433/postgres';

export default defineConfig({
  test: {
    env: { DATABASE_URL: testDb, DIRECT_URL: testDb, JWT_SECRET: 'test-secret' },
    globalSetup: './tests/globalSetup.js',
    // all files share one database, so run them one by one
    fileParallelism: false,
    pool: 'threads',
  },
});
