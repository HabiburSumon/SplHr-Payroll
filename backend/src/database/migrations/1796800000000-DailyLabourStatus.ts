import { MigrationInterface, QueryRunner } from 'typeorm';

export class DailyLabourStatus1796800000000 implements MigrationInterface {
  name = 'DailyLabourStatus1796800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "daily_labour_reports" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "project_name" character varying(200) NOT NULL,
        "location_address" character varying(300),
        "report_date" date NOT NULL,
        "note" text,
        "total_labour" integer NOT NULL DEFAULT 0,
        "image_urls" jsonb NOT NULL DEFAULT '[]',
        "submitted_by_user_id" uuid,
        "submitted_by_name" character varying(150),
        "employee_id" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_daily_labour_reports" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dlr_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE SET NULL
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_dlr_report_date" ON "daily_labour_reports" ("report_date")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_dlr_project_name" ON "daily_labour_reports" ("project_name")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "daily_labour_items" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "report_id" uuid NOT NULL,
        "labour_type" character varying(120) NOT NULL,
        "count" integer NOT NULL DEFAULT 1,
        "unit" character varying(20) NOT NULL DEFAULT 'Nos.',
        "sort_order" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_daily_labour_items" PRIMARY KEY ("id"),
        CONSTRAINT "FK_dli_report" FOREIGN KEY ("report_id") REFERENCES "daily_labour_reports"("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_dli_report_id" ON "daily_labour_items" ("report_id")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "daily_labour_items"`);
    await q.query(`DROP TABLE IF EXISTS "daily_labour_reports"`);
  }
}
