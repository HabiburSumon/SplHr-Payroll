import * as Joi from 'joi';

export const envSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().default(3000),
  CORS_ORIGINS: Joi.string().default('http://localhost:5173'),
  DB_HOST: Joi.string().required(),
  DB_PORT: Joi.number().default(5432),
  DB_USER: Joi.string().required(),
  DB_PASSWORD: Joi.string().required(),
  DB_NAME: Joi.string().required(),
  DB_SSL: Joi.boolean().default(false),
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_TTL: Joi.string().default('15m'),
  REFRESH_TTL_DAYS: Joi.number().default(7),
  COOKIE_SECURE: Joi.boolean().default(false),
  // 32 random bytes, base64 encoded. Used for AES-256-GCM field encryption.
  FIELD_ENCRYPTION_KEY: Joi.string().base64().length(44).required(),
  // Separate key for deterministic lookup hashes (HMAC), base64 encoded 32 bytes.
  FIELD_HASH_KEY: Joi.string().base64().length(44).required(),
  LOGIN_MAX_ATTEMPTS: Joi.number().default(5),
  LOGIN_LOCK_MINUTES: Joi.number().default(15),
  THROTTLE_TTL_SECONDS: Joi.number().default(60),
  THROTTLE_LIMIT: Joi.number().default(120),
  SEED_ADMIN_EMAIL: Joi.string().email().default('admin@example.com'),
  SEED_ADMIN_PASSWORD: Joi.string().min(10).allow('').optional(),
  LOG_LEVEL: Joi.string().default('info'),
});
