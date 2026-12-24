import { MigrationInterface, QueryRunner } from 'typeorm';

export class LeaveDualApprovalAndModify1796600000000 implements MigrationInterface {
  name = 'LeaveDualApprovalAndModify1796600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "leave_requests"
        ADD COLUMN IF NOT EXISTS "requested_days" numeric(5,2),
        ADD COLUMN IF NOT EXISTS "approved_from_date" date,
        ADD COLUMN IF NOT EXISTS "approved_to_date" date,
        ADD COLUMN IF NOT EXISTS "l1_approved_days" numeric(5,2),
        ADD COLUMN IF NOT EXISTS "l1_note" text,
        ADD COLUMN IF NOT EXISTS "l2_note" text,
        ADD COLUMN IF NOT EXISTS "rejected_by" uuid
    `);

    // Backfill requested_days for existing rows
    await q.query(`UPDATE "leave_requests" SET "requested_days" = "days" WHERE "requested_days" IS NULL`);

    // Ensure pending requests use strict 2-stage workflow (0 = awaiting HR/Manager, 1 = awaiting Admin)
    await q.query(`
      UPDATE "leave_requests"
         SET "required_levels" = 2,
             "approval_level" = CASE WHEN "l1_approved_by" IS NOT NULL THEN 1 ELSE 0 END
       WHERE "status" = 'pending'
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "leave_requests"
        DROP COLUMN IF EXISTS "rejected_by",
        DROP COLUMN IF EXISTS "l2_note",
        DROP COLUMN IF EXISTS "l1_note",
        DROP COLUMN IF EXISTS "l1_approved_days",
        DROP COLUMN IF EXISTS "approved_to_date",
        DROP COLUMN IF EXISTS "approved_from_date",
        DROP COLUMN IF EXISTS "requested_days"
    `);
  }
}
