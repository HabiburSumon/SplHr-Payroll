import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './typeorm.config';

/** Production entrypoint: `node dist/database/run-migrations.js` */
async function main() {
  const ds = new DataSource(buildDataSourceOptions(process.env));
  await ds.initialize();
  const ran = await ds.runMigrations({ transaction: 'each' });
  console.log(ran.length ? `Applied: ${ran.map((m) => m.name).join(', ')}` : 'Database is up to date');
  await ds.destroy();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
