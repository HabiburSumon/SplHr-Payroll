import { MigrationInterface, QueryRunner } from 'typeorm';

export class EmployeeSecondaryPhone1796200000000 implements MigrationInterface {
  name = 'EmployeeSecondaryPhone1796200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "secondary_phone" character varying(30)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "employees" DROP COLUMN IF EXISTS "secondary_phone"`);
  }
}
