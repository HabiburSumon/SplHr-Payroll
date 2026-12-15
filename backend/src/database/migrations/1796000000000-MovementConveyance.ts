import { MigrationInterface, QueryRunner } from 'typeorm';

export class MovementConveyance1796000000000 implements MigrationInterface {
  name = 'MovementConveyance1796000000000';

  public async up(q: QueryRunner): Promise<void> {
    // 1. Designation-Based Transport Mode Rules
    await q.query(`
      CREATE TABLE IF NOT EXISTS "transport_mode_rules" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tier_name" character varying(120) NOT NULL,
        "designation_keywords" jsonb NOT NULL DEFAULT '[]',
        "designation_id" uuid,
        "allowed_modes" jsonb NOT NULL DEFAULT '[]',
        "priority" integer NOT NULL DEFAULT 100,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_transport_mode_rules" PRIMARY KEY ("id"),
        CONSTRAINT "FK_tmr_designation" FOREIGN KEY ("designation_id") REFERENCES "designations"("id") ON DELETE SET NULL
      )
    `);

    // 2. Employee Movement Logs (trip/day header — direct submission, no approval needed)
    await q.query(`
      CREATE TABLE IF NOT EXISTS "movement_logs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "employee_id" uuid NOT NULL,
        "log_date" date NOT NULL,
        "project_name" character varying(150) NOT NULL DEFAULT 'Head Office',
        "total_amount" numeric(12,2) NOT NULL DEFAULT 0,
        "notes" text,
        "created_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_movement_logs" PRIMARY KEY ("id"),
        CONSTRAINT "FK_ml_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_ml_employee_date" ON "movement_logs" ("employee_id", "log_date")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_ml_project" ON "movement_logs" ("project_name")`);

    // 3. Movement Line Items (multiple rows per trip/day)
    await q.query(`
      CREATE TABLE IF NOT EXISTS "movement_entries" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "log_id" uuid NOT NULL,
        "entry_date" date NOT NULL,
        "from_location" character varying(200) NOT NULL,
        "to_location" character varying(200) NOT NULL,
        "purpose" character varying(500) NOT NULL,
        "transport_modes" jsonb NOT NULL DEFAULT '[]',
        "office_vehicle_used" boolean NOT NULL DEFAULT false,
        "deviation_note" character varying(500),
        "amount" numeric(10,2) NOT NULL DEFAULT 0,
        "attachment_url" character varying(500),
        "sort_order" integer NOT NULL DEFAULT 0,
        CONSTRAINT "PK_movement_entries" PRIMARY KEY ("id"),
        CONSTRAINT "FK_me_log" FOREIGN KEY ("log_id") REFERENCES "movement_logs"("id") ON DELETE CASCADE
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_me_log" ON "movement_entries" ("log_id")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_me_entry_date" ON "movement_entries" ("entry_date")`);

    // 4. Seed the 6 exact Designation-Based Transport Mode Tiers
    await q.query(`
      INSERT INTO "transport_mode_rules" ("tier_name", "designation_keywords", "allowed_modes", "priority", "is_active")
      SELECT v.tier, v.keywords::jsonb, v.modes::jsonb, v.prio, true
      FROM (VALUES
        ('Director to GM', '["director","managing director","executive director","deputy managing director","general manager","gm"]', '["Taxicab","Autorickshaw","Rickshaw"]', 10),
        ('DGM to Sr. Manager', '["dgm","deputy general manager","agm","assistant general manager","sr. manager","senior manager","sr manager"]', '["CNG","Rickshaw","Autorickshaw"]', 20),
        ('Manager to Asst. Manager', '["manager","asst. manager","asst manager","assistant manager","deputy manager"]', '["CNG","Rickshaw","Autorickshaw"]', 30),
        ('Sr. Executive to Executive / Sr. Engineer to Project Engineer / Asst. PE', '["sr. executive","sr executive","senior executive","executive","sr. engineer","sr engineer","senior engineer","project engineer","asst. pe","asst pe","assistant project engineer","engineer"]', '["Bus","Rickshaw","Autorickshaw"]', 40),
        ('Jr. Executive, Supervisor', '["jr. executive","jr executive","junior executive","supervisor"]', '["Bus","Rickshaw","Autorickshaw"]', 50),
        ('Office Assistant, Driver', '["office assistant","driver","peon","messenger","security","cleaner","attendant"]', '["Bus","Rickshaw","Autorickshaw"]', 60)
      ) AS v(tier, keywords, modes, prio)
      WHERE NOT EXISTS (SELECT 1 FROM "transport_mode_rules")
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "movement_entries"`);
    await q.query(`DROP TABLE IF EXISTS "movement_logs"`);
    await q.query(`DROP TABLE IF EXISTS "transport_mode_rules"`);
  }
}
