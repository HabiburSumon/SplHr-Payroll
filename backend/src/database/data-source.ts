import 'reflect-metadata';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './typeorm.config';

dotenv.config();
/** Used by the TypeORM CLI (migration:generate / run / revert). */
export default new DataSource(buildDataSourceOptions(process.env));
