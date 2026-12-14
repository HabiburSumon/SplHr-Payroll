import { DataSourceOptions } from 'typeorm';
import { join } from 'path';
import { SnakeNamingStrategy } from './snake-naming.strategy';

export function buildDataSourceOptions(env: NodeJS.ProcessEnv): DataSourceOptions {
  return {
    type: 'postgres',
    host: env.DB_HOST,
    port: Number(env.DB_PORT ?? 5432),
    username: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    ssl: env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
    namingStrategy: new SnakeNamingStrategy(),
    entities: [join(__dirname, '..', '**', '*.entity.{ts,js}')],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
    // Schema changes ship only as migrations. Never auto-sync, not even in development.
    synchronize: false,
    migrationsRun: false,
    logging: env.DB_LOGGING === 'true' ? ['query', 'error'] : ['error'],
    extra: { max: Number(env.DB_POOL_MAX ?? 10), statement_timeout: 30_000 },
  };
}
