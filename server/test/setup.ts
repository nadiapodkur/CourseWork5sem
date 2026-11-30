/**
 * Test environment. Integration tests use TEST_DATABASE_URL (a separate database that
 * they wipe); when it is not set they are skipped and only the unit tests run.
 */
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgres://unused:unused@localhost:1/unused';
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-0123456789abcdefghij';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret-0123456789abcdefghij';
process.env.BASE_DOMAIN ??= 'localhost';
process.env.CLIENT_ORIGIN ??= 'http://localhost:5173';
