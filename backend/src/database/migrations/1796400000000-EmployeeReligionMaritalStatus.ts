import { MigrationInterface, QueryRunner } from 'typeorm';

export class EmployeeReligionMaritalStatus1796400000000 implements MigrationInterface {
  name = 'EmployeeReligionMaritalStatus1796400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "employees"
        ADD COLUMN IF NOT EXISTS "religion" character varying(50),
        ADD COLUMN IF NOT EXISTS "marital_status" character varying(20),
        ADD COLUMN IF NOT EXISTS "spouse_name" character varying(150)
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "employees"
        DROP COLUMN IF EXISTS "spouse_name",
        DROP COLUMN IF EXISTS "marital_status",
        DROP COLUMN IF EXISTS "religion"
    `);
  }
}
