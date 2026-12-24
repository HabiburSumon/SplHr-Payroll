import { MigrationInterface, QueryRunner } from 'typeorm';

export class PayrollModule1796100000000 implements MigrationInterface {
  name = 'PayrollModule1796100000000';

  public async up(q: QueryRunner): Promise<void> {
    // 1. Configurable Pay Components (Earnings & Deductions)
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pay_components" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "code" character varying(30) NOT NULL,
        "name" character varying(120) NOT NULL,
        "category" character varying(15) NOT NULL,
        "calc_type" character varying(15) NOT NULL DEFAULT 'fixed',
        "default_value" numeric(12,2) NOT NULL DEFAULT 0,
        "percent_base" character varying(15),
        "is_taxable" boolean NOT NULL DEFAULT true,
        "is_system" boolean NOT NULL DEFAULT false,
        "sort_order" integer NOT NULL DEFAULT 100,
        "is_active" boolean NOT NULL DEFAULT true,
        "description" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pay_components" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pay_components_code" UNIQUE ("code"),
        CONSTRAINT "chk_pc_category" CHECK (category IN ('earning','deduction')),
        CONSTRAINT "chk_pc_calc_type" CHECK (calc_type IN ('fixed','percentage')),
        CONSTRAINT "chk_pc_percent_base" CHECK (percent_base IS NULL OR percent_base IN ('basic','gross'))
      )
    `);

    // 2. Optional Default Salary Scales per Grade
    await q.query(`
      CREATE TABLE IF NOT EXISTS "grade_salary_scales" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "grade_id" uuid NOT NULL,
        "default_gross" numeric(14,2) NOT NULL DEFAULT 0,
        "basic_percent" numeric(5,2) NOT NULL DEFAULT 50,
        "house_rent_percent" numeric(5,2) NOT NULL DEFAULT 25,
        "medical_percent" numeric(5,2) NOT NULL DEFAULT 10,
        "conveyance_fixed" numeric(12,2) NOT NULL DEFAULT 0,
        "pf_percent" numeric(5,2) NOT NULL DEFAULT 0,
        "tax_percent" numeric(5,2) NOT NULL DEFAULT 0,
        "notes" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_grade_salary_scales" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_grade_salary_scales_grade" UNIQUE ("grade_id"),
        CONSTRAINT "FK_gss_grade" FOREIGN KEY ("grade_id") REFERENCES "grades"("id") ON DELETE CASCADE
      )
    `);

    // 3. Employee Salary Structures
    await q.query(`
      CREATE TABLE IF NOT EXISTS "salary_structures" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "employee_id" uuid NOT NULL,
        "gross_salary" numeric(14,2) NOT NULL DEFAULT 0,
        "basic_salary" numeric(14,2) NOT NULL DEFAULT 0,
        "total_allowances" numeric(14,2) NOT NULL DEFAULT 0,
        "total_deductions" numeric(14,2) NOT NULL DEFAULT 0,
        "net_salary" numeric(14,2) NOT NULL DEFAULT 0,
        "payment_method" character varying(20) NOT NULL DEFAULT 'bank_transfer',
        "effective_from" date NOT NULL,
        "effective_to" date,
        "is_active" boolean NOT NULL DEFAULT true,
        "notes" text,
        "created_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_salary_structures" PRIMARY KEY ("id"),
        CONSTRAINT "FK_ss_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_ss_payment_method" CHECK (payment_method IN ('bank_transfer','cash','cheque','mobile_banking'))
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_ss_employee_active" ON "salary_structures" ("employee_id", "is_active")`);

    // 4. Salary Structure Line Items
    await q.query(`
      CREATE TABLE IF NOT EXISTS "salary_structure_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "structure_id" uuid NOT NULL,
        "component_id" uuid NOT NULL,
        "code" character varying(30) NOT NULL,
        "name" character varying(120) NOT NULL,
        "category" character varying(15) NOT NULL,
        "calc_type" character varying(15) NOT NULL,
        "rate_or_amount" numeric(12,2) NOT NULL DEFAULT 0,
        "percent_base" character varying(15),
        "computed_amount" numeric(14,2) NOT NULL DEFAULT 0,
        "is_taxable" boolean NOT NULL DEFAULT true,
        "sort_order" integer NOT NULL DEFAULT 100,
        CONSTRAINT "PK_salary_structure_items" PRIMARY KEY ("id"),
        CONSTRAINT "FK_ssi_structure" FOREIGN KEY ("structure_id") REFERENCES "salary_structures"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_ssi_component" FOREIGN KEY ("component_id") REFERENCES "pay_components"("id") ON DELETE RESTRICT
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_ssi_structure" ON "salary_structure_items" ("structure_id")`);

    // 5. Monthly Pay Runs
    await q.query(`
      CREATE TABLE IF NOT EXISTS "pay_runs" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "run_no" character varying(30) NOT NULL,
        "month" character(7) NOT NULL,
        "business_id" uuid,
        "department_id" uuid,
        "status" character varying(20) NOT NULL DEFAULT 'draft',
        "payment_date" date,
        "working_days" integer NOT NULL DEFAULT 22,
        "include_on_notice" boolean NOT NULL DEFAULT true,
        "include_separated_settlement" boolean NOT NULL DEFAULT true,
        "include_conveyance" boolean NOT NULL DEFAULT true,
        "conveyance_taxable" boolean NOT NULL DEFAULT false,
        "employee_count" integer NOT NULL DEFAULT 0,
        "total_gross" numeric(14,2) NOT NULL DEFAULT 0,
        "total_deductions" numeric(14,2) NOT NULL DEFAULT 0,
        "total_net" numeric(14,2) NOT NULL DEFAULT 0,
        "notes" text,
        "created_by" uuid,
        "reviewed_by" uuid,
        "reviewed_at" TIMESTAMP WITH TIME ZONE,
        "approved_by" uuid,
        "approved_at" TIMESTAMP WITH TIME ZONE,
        "paid_by" uuid,
        "paid_at" TIMESTAMP WITH TIME ZONE,
        "locked_by" uuid,
        "locked_at" TIMESTAMP WITH TIME ZONE,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_pay_runs" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_pay_runs_run_no" UNIQUE ("run_no"),
        CONSTRAINT "FK_pr_business" FOREIGN KEY ("business_id") REFERENCES "business_concerns"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_pr_department" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL,
        CONSTRAINT "chk_pr_status" CHECK (status IN ('draft','under_review','approved','paid','locked'))
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_pr_month_status" ON "pay_runs" ("month", "status")`);

    // 6. Payslips (one per employee per pay run)
    await q.query(`
      CREATE TABLE IF NOT EXISTS "payslips" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "payslip_no" character varying(30) NOT NULL,
        "pay_run_id" uuid NOT NULL,
        "employee_id" uuid NOT NULL,
        "snapshot" jsonb NOT NULL,
        "month" character(7) NOT NULL,
        "working_days" integer NOT NULL DEFAULT 22,
        "present_days" numeric(5,2) NOT NULL DEFAULT 0,
        "unpaid_leave_days" numeric(5,2) NOT NULL DEFAULT 0,
        "absent_days" numeric(5,2) NOT NULL DEFAULT 0,
        "late_days" integer NOT NULL DEFAULT 0,
        "overtime_hours" numeric(6,2) NOT NULL DEFAULT 0,
        "conveyance_amount" numeric(12,2) NOT NULL DEFAULT 0,
        "gross_earnings" numeric(14,2) NOT NULL DEFAULT 0,
        "total_deductions" numeric(14,2) NOT NULL DEFAULT 0,
        "net_pay" numeric(14,2) NOT NULL DEFAULT 0,
        "payment_method" character varying(20) NOT NULL DEFAULT 'bank_transfer',
        "payment_date" date,
        "pay_status" character varying(20) NOT NULL DEFAULT 'draft',
        "is_final_settlement" boolean NOT NULL DEFAULT false,
        "flags" jsonb NOT NULL DEFAULT '[]',
        "notes" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payslips" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_payslips_no" UNIQUE ("payslip_no"),
        CONSTRAINT "UQ_payslips_run_emp" UNIQUE ("pay_run_id", "employee_id"),
        CONSTRAINT "FK_ps_pay_run" FOREIGN KEY ("pay_run_id") REFERENCES "pay_runs"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_ps_employee" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT,
        CONSTRAINT "chk_ps_pay_status" CHECK (pay_status IN ('draft','under_review','approved','paid','locked')),
        CONSTRAINT "chk_ps_payment_method" CHECK (payment_method IN ('bank_transfer','cash','cheque','mobile_banking'))
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_ps_employee_month" ON "payslips" ("employee_id", "month")`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_ps_month_status" ON "payslips" ("month", "pay_status")`);

    // 7. Itemized Payslip Lines
    await q.query(`
      CREATE TABLE IF NOT EXISTS "payslip_items" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "payslip_id" uuid NOT NULL,
        "component_id" uuid,
        "code" character varying(30) NOT NULL,
        "name" character varying(120) NOT NULL,
        "category" character varying(15) NOT NULL,
        "amount" numeric(14,2) NOT NULL DEFAULT 0,
        "is_taxable" boolean NOT NULL DEFAULT true,
        "is_adjustment" boolean NOT NULL DEFAULT false,
        "source" character varying(20) NOT NULL DEFAULT 'structure',
        "note" character varying(300),
        "sort_order" integer NOT NULL DEFAULT 100,
        CONSTRAINT "PK_payslip_items" PRIMARY KEY ("id"),
        CONSTRAINT "FK_psi_payslip" FOREIGN KEY ("payslip_id") REFERENCES "payslips"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_psi_component" FOREIGN KEY ("component_id") REFERENCES "pay_components"("id") ON DELETE SET NULL,
        CONSTRAINT "chk_psi_category" CHECK (category IN ('earning','deduction'))
      )
    `);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_psi_payslip" ON "payslip_items" ("payslip_id")`);

    // 8. Seed Default Pay Components (Earnings & Deductions)
    await q.query(`
      INSERT INTO "pay_components" ("code", "name", "category", "calc_type", "default_value", "percent_base", "is_taxable", "is_system", "sort_order", "is_active", "description")
      VALUES
        ('BASIC', 'Basic Salary', 'earning', 'percentage', 50, 'gross', true, true, 10, true, 'Core base salary component'),
        ('HRA', 'House Rent Allowance', 'earning', 'percentage', 50, 'basic', true, true, 20, true, 'House rent allowance (% of Basic)'),
        ('MED', 'Medical Allowance', 'earning', 'percentage', 10, 'basic', false, true, 30, true, 'Medical & healthcare allowance'),
        ('CONV', 'Conveyance Allowance', 'earning', 'fixed', 2500, NULL, false, true, 40, true, 'Monthly fixed conveyance / movement reimbursement'),
        ('OT', 'Overtime', 'earning', 'fixed', 0, NULL, true, true, 50, true, 'Approved overtime hours payout from Attendance'),
        ('BONUS', 'Bonus', 'earning', 'fixed', 0, NULL, true, true, 60, true, 'Festival, performance, or ad-hoc bonus'),
        ('OTHER_EARN', 'Other Allowance', 'earning', 'fixed', 0, NULL, true, false, 70, true, 'Miscellaneous taxable or special allowance'),
        ('TAX', 'Income Tax / AIT', 'deduction', 'fixed', 0, NULL, false, true, 110, true, 'Monthly tax deducted at source (AIT)'),
        ('PF', 'Provident Fund (Employee)', 'deduction', 'percentage', 5, 'basic', false, true, 120, true, 'Employee provident fund contribution'),
        ('LOAN', 'Loan / Advance Recovery', 'deduction', 'fixed', 0, NULL, false, true, 130, true, 'Monthly installment recovery for loans or salary advances'),
        ('ABSENT', 'Absent / Unpaid Leave Deduction', 'deduction', 'fixed', 0, NULL, false, true, 140, true, 'Auto-calculated deduction for absent or unpaid leave days'),
        ('LATE', 'Late Penalty', 'deduction', 'fixed', 0, NULL, false, true, 150, true, 'Auto-calculated deduction per attendance late rule'),
        ('OTHER_DED', 'Other Deduction', 'deduction', 'fixed', 0, NULL, false, false, 160, true, 'Miscellaneous salary deduction')
      ON CONFLICT ("code") DO NOTHING
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "payslip_items"`);
    await q.query(`DROP TABLE IF EXISTS "payslips"`);
    await q.query(`DROP TABLE IF EXISTS "pay_runs"`);
    await q.query(`DROP TABLE IF EXISTS "salary_structure_items"`);
    await q.query(`DROP TABLE IF EXISTS "salary_structures"`);
    await q.query(`DROP TABLE IF EXISTS "grade_salary_scales"`);
    await q.query(`DROP TABLE IF EXISTS "pay_components"`);
  }
}
