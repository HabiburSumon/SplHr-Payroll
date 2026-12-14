import { MigrationInterface, QueryRunner } from 'typeorm';

export class LeaveAttendanceSuite1795938500000 implements MigrationInterface {
  name = 'LeaveAttendanceSuite1795938500000';

  public async up(q: QueryRunner): Promise<void> {
    // 1. Expand leave type CHECK constraints to include 'casual'
    await q.query(`ALTER TABLE "leave_requests" DROP CONSTRAINT IF EXISTS "chk_lr_type"`);
    await q.query(`
      ALTER TABLE "leave_requests" ADD CONSTRAINT "chk_lr_type" CHECK (
        type IN ('annual','casual','sick','maternity','paternity','marriage','bereavement','compensatory','unpaid','study','other')
      )
    `);
    await q.query(`ALTER TABLE "leave_balances" DROP CONSTRAINT IF EXISTS "chk_lb_type"`);
    await q.query(`
      ALTER TABLE "leave_balances" ADD CONSTRAINT "chk_lb_type" CHECK (
        type IN ('annual','casual','sick','maternity','paternity','marriage','bereavement','compensatory','unpaid','study','other')
      )
    `);

    // 2. Shifts (SHF-01)
    await q.query(`
      CREATE TABLE "shifts" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "code" character varying(30) NOT NULL,
        "name" character varying(120) NOT NULL,
        "start_time" character varying(8) NOT NULL,
        "end_time" character varying(8) NOT NULL,
        "grace_minutes" integer NOT NULL DEFAULT 15,
        "break_minutes" integer NOT NULL DEFAULT 60,
        "weekly_off_days" jsonb NOT NULL DEFAULT '[5,6]',
        "is_night_shift" boolean NOT NULL DEFAULT false,
        "is_rotating" boolean NOT NULL DEFAULT false,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shifts" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_shifts_code" UNIQUE ("code")
      )
    `);

    // 3. Shift assignments (SHF-02)
    await q.query(`
      CREATE TABLE "shift_assignments" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "employee_id" uuid NOT NULL,
        "shift_id" uuid NOT NULL,
        "effective_from" date NOT NULL,
        "effective_to" date,
        "assigned_by" uuid,
        "remarks" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shift_assignments" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shift_assignments_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_shift_assignments_shift" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);
    await q.query(`CREATE INDEX "IDX_shift_assignments_emp_dates" ON "shift_assignments" ("employee_id", "effective_from", "effective_to")`);

    // 4. Shift swap / temporary change requests (SHF-03)
    await q.query(`
      CREATE TABLE "shift_swap_requests" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "employee_id" uuid NOT NULL,
        "target_employee_id" uuid,
        "requested_shift_id" uuid NOT NULL,
        "swap_date" date NOT NULL,
        "end_date" date,
        "reason" text,
        "status" character varying(15) NOT NULL DEFAULT 'pending',
        "reviewed_by" uuid,
        "reviewed_at" TIMESTAMP WITH TIME ZONE,
        "review_note" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_shift_swap_requests" PRIMARY KEY ("id"),
        CONSTRAINT "FK_shift_swap_emp" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_shift_swap_target" FOREIGN KEY ("target_employee_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_shift_swap_shift" FOREIGN KEY ("requested_shift_id") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION
      )
    `);
    await q.query(`CREATE INDEX "IDX_shift_swap_emp_status" ON "shift_swap_requests" ("employee_id", "status")`);

    // 5. Holidays (HOL-01..03)
    await q.query(`
      CREATE TABLE "holidays" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" character varying(150) NOT NULL,
        "date" date NOT NULL,
        "type" character varying(20) NOT NULL DEFAULT 'national',
        "location" character varying(150),
        "is_working_holiday" boolean NOT NULL DEFAULT false,
        "description" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_holidays" PRIMARY KEY ("id")
      )
    `);
    await q.query(`CREATE INDEX "IDX_holidays_date" ON "holidays" ("date")`);

    // 6. Leave type configurations & group policies (LVT-01..03)
    await q.query(`
      CREATE TABLE "leave_type_configs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "type" character varying(20) NOT NULL,
        "name" character varying(120) NOT NULL,
        "is_paid" boolean NOT NULL DEFAULT true,
        "yearly_entitlement" numeric(5,2) NOT NULL DEFAULT 0,
        "accrual_method" character varying(20) NOT NULL DEFAULT 'annual_upfront',
        "carry_forward_limit" numeric(5,2) NOT NULL DEFAULT 0,
        "encashable" boolean NOT NULL DEFAULT false,
        "encashment_limit" numeric(5,2) NOT NULL DEFAULT 0,
        "eligible_gender" character varying(10) NOT NULL DEFAULT 'all',
        "eligible_employment_types" jsonb NOT NULL DEFAULT '["permanent","probation","contractual","part_time","intern"]',
        "min_service_months" integer NOT NULL DEFAULT 0,
        "allow_negative_balance" boolean NOT NULL DEFAULT false,
        "requires_attachment" boolean NOT NULL DEFAULT false,
        "employee_group" character varying(120),
        "department_id" uuid,
        "employment_type" character varying(20),
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_leave_type_configs" PRIMARY KEY ("id")
      )
    `);
    await q.query(`CREATE INDEX "IDX_leave_type_configs_type" ON "leave_type_configs" ("type")`);

    // 7. Overtime & Late Deduction Rules (OVT-02..03, LAT-02)
    await q.query(`
      CREATE TABLE "overtime_rules" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" character varying(120) NOT NULL,
        "employment_type" character varying(20),
        "weekday_rate" numeric(4,2) NOT NULL DEFAULT 1.5,
        "weekend_rate" numeric(4,2) NOT NULL DEFAULT 2.0,
        "holiday_rate" numeric(4,2) NOT NULL DEFAULT 2.5,
        "daily_limit_hours" numeric(4,2) NOT NULL DEFAULT 4,
        "weekly_limit_hours" numeric(5,2) NOT NULL DEFAULT 16,
        "monthly_limit_hours" numeric(5,2) NOT NULL DEFAULT 48,
        "late_threshold_count" integer NOT NULL DEFAULT 3,
        "late_deduction_type" character varying(20) NOT NULL DEFAULT 'leave',
        "late_deduction_days" numeric(4,2) NOT NULL DEFAULT 1,
        "auto_calculate" boolean NOT NULL DEFAULT true,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_overtime_rules" PRIMARY KEY ("id")
      )
    `);

    // 8. Overtime requests (OVT-01, OVT-03, OVT-04)
    await q.query(`
      CREATE TABLE "overtime_requests" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "employee_id" uuid NOT NULL,
        "date" date NOT NULL,
        "hours" numeric(4,2) NOT NULL,
        "rate_multiplier" numeric(4,2) NOT NULL DEFAULT 1.5,
        "day_type" character varying(15) NOT NULL DEFAULT 'weekday',
        "reason" text,
        "status" character varying(15) NOT NULL DEFAULT 'pending',
        "reviewed_by" uuid,
        "reviewed_at" TIMESTAMP WITH TIME ZONE,
        "review_note" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_overtime_requests" PRIMARY KEY ("id"),
        CONSTRAINT "FK_overtime_requests_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);
    await q.query(`CREATE INDEX "IDX_overtime_requests_emp_date" ON "overtime_requests" ("employee_id", "date")`);

    // 9. Attendance corrections & exemptions (ATT-03, LAT-03)
    await q.query(`
      CREATE TABLE "attendance_corrections" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "employee_id" uuid NOT NULL,
        "attendance_id" uuid,
        "date" date NOT NULL,
        "kind" character varying(20) NOT NULL DEFAULT 'correction',
        "requested_status" character varying(12) NOT NULL DEFAULT 'present',
        "requested_check_in" character varying(8),
        "requested_check_out" character varying(8),
        "reason" text NOT NULL,
        "status" character varying(15) NOT NULL DEFAULT 'pending',
        "reviewed_by" uuid,
        "reviewed_at" TIMESTAMP WITH TIME ZONE,
        "review_note" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_attendance_corrections" PRIMARY KEY ("id"),
        CONSTRAINT "FK_att_corr_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_att_corr_record" FOREIGN KEY ("attendance_id") REFERENCES "attendance_records"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )
    `);
    await q.query(`CREATE INDEX "IDX_att_corr_emp_status" ON "attendance_corrections" ("employee_id", "status")`);

    // 10. Multi-level leave approval delegation (LVA-03)
    await q.query(`
      CREATE TABLE "approval_delegations" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "delegator_user_id" uuid NOT NULL,
        "delegate_user_id" uuid NOT NULL,
        "from_date" date NOT NULL,
        "to_date" date NOT NULL,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_approval_delegations" PRIMARY KEY ("id"),
        CONSTRAINT "FK_delegation_delegator" FOREIGN KEY ("delegator_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
        CONSTRAINT "FK_delegation_delegate" FOREIGN KEY ("delegate_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION
      )
    `);

    // 11. Alter attendance_records for shift, source, IP/location, late/early, exemption
    await q.query(`
      ALTER TABLE "attendance_records"
        ADD COLUMN IF NOT EXISTS "shift_id" uuid,
        ADD COLUMN IF NOT EXISTS "source" character varying(15) NOT NULL DEFAULT 'manual',
        ADD COLUMN IF NOT EXISTS "check_in_ip" character varying(64),
        ADD COLUMN IF NOT EXISTS "check_in_location" character varying(255),
        ADD COLUMN IF NOT EXISTS "check_out_ip" character varying(64),
        ADD COLUMN IF NOT EXISTS "check_out_location" character varying(255),
        ADD COLUMN IF NOT EXISTS "late_minutes" integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "early_leave_minutes" integer NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "is_exempt" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "exemption_reason" character varying(100)
    `);

    // 12. Alter leave_requests for half-day, attachment, and multi-level approval
    await q.query(`
      ALTER TABLE "leave_requests"
        ADD COLUMN IF NOT EXISTS "is_half_day" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "half_day_period" character varying(15),
        ADD COLUMN IF NOT EXISTS "attachment_url" character varying(500),
        ADD COLUMN IF NOT EXISTS "approval_level" integer NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS "required_levels" integer NOT NULL DEFAULT 2,
        ADD COLUMN IF NOT EXISTS "l1_approved_by" uuid,
        ADD COLUMN IF NOT EXISTS "l1_approved_at" TIMESTAMP WITH TIME ZONE,
        ADD COLUMN IF NOT EXISTS "l2_approved_by" uuid,
        ADD COLUMN IF NOT EXISTS "l2_approved_at" TIMESTAMP WITH TIME ZONE
    `);

    // 13. Seed default shift, overtime/late rule, and leave type configs
    await q.query(`
      INSERT INTO "shifts" ("code", "name", "start_time", "end_time", "grace_minutes", "break_minutes", "weekly_off_days", "is_night_shift", "is_rotating", "is_active")
      VALUES ('DAY', 'Standard Day Shift', '09:00', '18:00', 15, 60, '[5,6]', false, false, true)
      ON CONFLICT ("code") DO NOTHING
    `);

    await q.query(`
      INSERT INTO "overtime_rules" ("name", "employment_type", "weekday_rate", "weekend_rate", "holiday_rate", "daily_limit_hours", "weekly_limit_hours", "monthly_limit_hours", "late_threshold_count", "late_deduction_type", "late_deduction_days", "auto_calculate", "is_active")
      SELECT 'Default Company Policy', NULL, 1.5, 2.0, 2.5, 4, 16, 48, 3, 'leave', 1, true, true
      WHERE NOT EXISTS (SELECT 1 FROM "overtime_rules")
    `);

    await q.query(`
      INSERT INTO "leave_type_configs" ("type", "name", "is_paid", "yearly_entitlement", "accrual_method", "carry_forward_limit", "encashable", "encashment_limit", "eligible_gender", "min_service_months", "allow_negative_balance", "requires_attachment")
      SELECT v.type, v.name, v.is_paid, v.entitled, v.accrual, v.cf, v.enc, v.enc_lim, v.gender, v.min_m, v.neg, v.att
      FROM (VALUES
        ('annual', 'Annual Leave', true, 18, 'monthly', 10, true, 10, 'all', 3, false, false),
        ('casual', 'Casual Leave', true, 10, 'annual_upfront', 0, false, 0, 'all', 0, false, false),
        ('sick', 'Sick Leave', true, 14, 'annual_upfront', 0, false, 0, 'all', 0, false, true),
        ('maternity', 'Maternity Leave', true, 112, 'annual_upfront', 0, false, 0, 'female', 6, false, true),
        ('paternity', 'Paternity Leave', true, 10, 'annual_upfront', 0, false, 0, 'male', 3, false, false),
        ('unpaid', 'Leave Without Pay', false, 0, 'annual_upfront', 0, false, 0, 'all', 0, true, false),
        ('compensatory', 'Compensatory Off', true, 0, 'annual_upfront', 5, false, 0, 'all', 0, false, false),
        ('marriage', 'Marriage Leave', true, 5, 'annual_upfront', 0, false, 0, 'all', 3, false, false),
        ('bereavement', 'Bereavement Leave', true, 5, 'annual_upfront', 0, false, 0, 'all', 0, false, false),
        ('study', 'Study Leave', false, 0, 'annual_upfront', 0, false, 0, 'all', 12, false, true),
        ('other', 'Other Leave', false, 0, 'annual_upfront', 0, false, 0, 'all', 0, false, false)
      ) AS v(type, name, is_paid, entitled, accrual, cf, enc, enc_lim, gender, min_m, neg, att)
      WHERE NOT EXISTS (SELECT 1 FROM "leave_type_configs")
    `);

    // 14. Ensure manager roles receive leave:approve (in case DB was seeded before this update)
    await q.query(`
      INSERT INTO "role_permissions" ("role_id", "permission_id")
      SELECT r.id, p.id
      FROM "roles" r
      JOIN "permissions" p ON p.code = 'leave:approve'
      WHERE r.name IN ('Department Head', 'Line Manager')
      ON CONFLICT DO NOTHING
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "approval_delegations"`);
    await q.query(`DROP TABLE IF EXISTS "attendance_corrections"`);
    await q.query(`DROP TABLE IF EXISTS "overtime_requests"`);
    await q.query(`DROP TABLE IF EXISTS "overtime_rules"`);
    await q.query(`DROP TABLE IF EXISTS "leave_type_configs"`);
    await q.query(`DROP TABLE IF EXISTS "holidays"`);
    await q.query(`DROP TABLE IF EXISTS "shift_swap_requests"`);
    await q.query(`DROP TABLE IF EXISTS "shift_assignments"`);
    await q.query(`DROP TABLE IF EXISTS "shifts"`);
  }
}
