import { MigrationInterface, QueryRunner } from 'typeorm';

export class MovementFixedConveyance1796700000000 implements MigrationInterface {
  name = 'MovementFixedConveyance1796700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "movement_entries"
        ADD COLUMN IF NOT EXISTS "is_fixed_conveyance" boolean NOT NULL DEFAULT false
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "movement_entries"
        DROP COLUMN IF EXISTS "is_fixed_conveyance"
    `);
  }
}
