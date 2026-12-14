import 'reflect-metadata';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../typeorm.config';
import { seed } from './seed';

dotenv.config();

async function main() {
  const ds = new DataSource(buildDataSourceOptions(process.env));
  await ds.initialize();
  const res = await seed(ds, {
    adminEmail: process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com',
    adminPassword: process.env.SEED_ADMIN_PASSWORD || undefined,
  });
  console.log(`Seed complete. Super Admin: ${res.adminEmail}`);
  if (res.adminPassword) {
    console.log(`Generated one-time password (must be changed at first login): ${res.adminPassword}`);
  }
  await ds.destroy();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
