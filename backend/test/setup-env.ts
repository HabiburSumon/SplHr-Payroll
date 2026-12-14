// Loaded before any module so ConfigModule validates the test environment.
process.env.NODE_ENV = 'test';
process.env.DB_HOST = process.env.TEST_DB_HOST ?? 'localhost';
process.env.DB_PORT = process.env.TEST_DB_PORT ?? '5432';
process.env.DB_USER = process.env.TEST_DB_USER ?? 'hr';
process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD ?? 'hr_dev_pw';
process.env.DB_NAME = process.env.TEST_DB_NAME ?? 'hr_payroll_test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-0123456789abcdef0123456789';
process.env.FIELD_ENCRYPTION_KEY = Buffer.from('0123456789abcdef0123456789abcdef').toString('base64');
process.env.FIELD_HASH_KEY = Buffer.from('fedcba9876543210fedcba9876543210').toString('base64');
process.env.THROTTLE_LIMIT = '100000';
process.env.LOGIN_MAX_ATTEMPTS = '5';
process.env.CORS_ORIGINS = 'http://localhost:5173';
process.env.LOGIN_THROTTLE_LIMIT = '100000';
process.env.REFRESH_THROTTLE_LIMIT = '100000';
