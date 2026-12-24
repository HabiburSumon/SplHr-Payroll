import { MigrationInterface, QueryRunner } from 'typeorm';

export class DailyLabourAmountAndDept1796900000000 implements MigrationInterface {
  name = 'DailyLabourAmountAndDept1796900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "daily_labour_reports"
        ADD COLUMN IF NOT EXISTS "department_id" uuid,
        ADD COLUMN IF NOT EXISTS "total_amount" numeric(14,2) NOT NULL DEFAULT 0
    `);
    await q.query(`
      ALTER TABLE "daily_labour_items"
        ADD COLUMN IF NOT EXISTS "amount" numeric(14,2) NOT NULL DEFAULT 0
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "daily_labour_items" DROP COLUMN IF EXISTS "amount"`);
    await q.query(`
      ALTER TABLE "daily_labour_reports"
        DROP COLUMN IF EXISTS "total_amount",
        DROP COLUMN IF EXISTS "department_id"
    `);
  }
}
