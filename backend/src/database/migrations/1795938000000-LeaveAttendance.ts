import { MigrationInterface, QueryRunner } from 'typeorm';

export class LeaveAttendance1795938000000 implements MigrationInterface {
  name = 'LeaveAttendance1795938000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "leave_requests" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "employee_id" uuid NOT NULL,
        "type" character varying(15) NOT NULL,
        "from_date" date NOT NULL,
        "to_date" date NOT NULL,
        "days" numeric(5,2) NOT NULL,
        "status" character varying(15) NOT NULL DEFAULT 'pending',
        "reason" text,
        "approved_by" uuid,
        "approved_at" TIMESTAMP WITH TIME ZONE,
        "rejection_reason" text,
        "created_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_leave_requests" PRIMARY KEY ("id")
      )
    `);
    await q.query(`CREATE INDEX "IDX_leave_requests_employee" ON "leave_requests" ("employee_id")`);
    await q.query(`CREATE INDEX "IDX_leave_requests_status" ON "leave_requests" ("status")`);
    await q.query(`CREATE INDEX "IDX_leave_requests_dates" ON "leave_requests" ("from_date", "to_date")`);

    await q.query(`
      CREATE TABLE "leave_balances" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "employee_id" uuid NOT NULL,
        "year" integer NOT NULL,
        "type" character varying(15) NOT NULL,
        "entitled" numeric(5,2) NOT NULL DEFAULT 0,
        "carried_forward" numeric(5,2) NOT NULL DEFAULT 0,
        "taken" numeric(5,2) NOT NULL DEFAULT 0,
        "balance" numeric(5,2) NOT NULL DEFAULT 0,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_leave_balances" PRIMARY KEY ("id")
      )
    `);
    await q.query(`CREATE UNIQUE INDEX "UQ_leave_balances_emp_year_type" ON "leave_balances" ("employee_id", "year", "type")`);
    await q.query(`CREATE INDEX "IDX_leave_balances_employee" ON "leave_balances" ("employee_id")`);
    await q.query(`CREATE INDEX "IDX_leave_balances_year" ON "leave_balances" ("year")`);
    await q.query(`CREATE INDEX "IDX_leave_balances_type" ON "leave_balances" ("type")`);

    await q.query(`
      CREATE TABLE "attendance_records" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "employee_id" uuid NOT NULL,
        "date" date NOT NULL,
        "status" character varying(12) NOT NULL DEFAULT 'present',
        "check_in" time,
        "check_out" time,
        "work_hours" numeric(4,2) NOT NULL DEFAULT 0,
        "overtime_hours" numeric(4,2) NOT NULL DEFAULT 0,
        "leave_request_id" uuid,
        "remarks" text,
        "recorded_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_attendance_records" PRIMARY KEY ("id")
      )
    `);
    await q.query(`CREATE UNIQUE INDEX "UQ_attendance_records_emp_date" ON "attendance_records" ("employee_id", "date")`);
    await q.query(`CREATE INDEX "IDX_attendance_records_employee" ON "attendance_records" ("employee_id")`);
    await q.query(`CREATE INDEX "IDX_attendance_records_date" ON "attendance_records" ("date")`);
    await q.query(`CREATE INDEX "IDX_attendance_records_status" ON "attendance_records" ("status")`);
    await q.query(`CREATE INDEX "IDX_attendance_records_leave_request" ON "attendance_records" ("leave_request_id")`);

    await q.query(`
      ALTER TABLE "leave_requests"
      ADD CONSTRAINT "FK_leave_requests_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
    `);
    await q.query(`
      ALTER TABLE "leave_balances"
      ADD CONSTRAINT "FK_leave_balances_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
    `);
    await q.query(`
      ALTER TABLE "attendance_records"
      ADD CONSTRAINT "FK_attendance_records_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
    `);
    await q.query(`
      ALTER TABLE "attendance_records"
      ADD CONSTRAINT "FK_attendance_records_leave_request" FOREIGN KEY ("leave_request_id") REFERENCES "leave_requests"("id") ON DELETE SET NULL ON UPDATE NO ACTION
    `);

    // CHECK constraints
    await q.query(`
      ALTER TABLE "leave_requests" ADD CONSTRAINT "chk_lr_type" CHECK (
        type IN ('annual','sick','maternity','paternity','marriage','bereavement','compensatory','unpaid','study','other')
      )
    `);
    await q.query(`
      ALTER TABLE "leave_requests" ADD CONSTRAINT "chk_lr_status" CHECK (
        status IN ('pending','approved','rejected','cancelled')
      )
    `);
    await q.query(`
      ALTER TABLE "leave_balances" ADD CONSTRAINT "chk_lb_type" CHECK (
        type IN ('annual','sick','maternity','paternity','marriage','bereavement','compensatory','unpaid','study','other')
      )
    `);
    await q.query(`
      ALTER TABLE "attendance_records" ADD CONSTRAINT "chk_ar_status" CHECK (
        status IN ('present','absent','late','half_day','on_leave','holiday','weekend')
      )
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "attendance_records" DROP CONSTRAINT IF EXISTS "FK_attendance_records_leave_request"`);
    await q.query(`ALTER TABLE "attendance_records" DROP CONSTRAINT IF EXISTS "FK_attendance_records_employee"`);
    await q.query(`ALTER TABLE "leave_balances" DROP CONSTRAINT IF EXISTS "FK_leave_balances_employee"`);
    await q.query(`ALTER TABLE "leave_requests" DROP CONSTRAINT IF EXISTS "FK_leave_requests_employee"`);

    await q.query(`DROP INDEX IF EXISTS "IDX_attendance_records_leave_request"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_attendance_records_status"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_attendance_records_date"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_attendance_records_employee"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_attendance_records_emp_date"`);

    await q.query(`DROP INDEX IF EXISTS "IDX_leave_balances_type"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_leave_balances_year"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_leave_balances_employee"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_leave_balances_emp_year_type"`);

    await q.query(`DROP INDEX IF EXISTS "IDX_leave_requests_dates"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_leave_requests_status"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_leave_requests_employee"`);

    await q.query(`ALTER TABLE "attendance_records" DROP CONSTRAINT IF EXISTS "chk_ar_status"`);
    await q.query(`ALTER TABLE "leave_balances" DROP CONSTRAINT IF EXISTS "chk_lb_type"`);
    await q.query(`ALTER TABLE "leave_requests" DROP CONSTRAINT IF EXISTS "chk_lr_status"`);
    await q.query(`ALTER TABLE "leave_requests" DROP CONSTRAINT IF EXISTS "chk_lr_type"`);

    await q.query(`DROP TABLE "attendance_records"`);
    await q.query(`DROP TABLE "leave_balances"`);
    await q.query(`DROP TABLE "leave_requests"`);
  }
}