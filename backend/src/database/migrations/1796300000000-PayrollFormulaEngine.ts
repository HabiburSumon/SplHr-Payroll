import { MigrationInterface, QueryRunner } from 'typeorm';

export class PayrollFormulaEngine1796300000000 implements MigrationInterface {
  name = 'PayrollFormulaEngine1796300000000';

  public async up(q: QueryRunner): Promise<void> {
    // 1. Employee master payroll & BEFTN fields
    await q.query(`
      ALTER TABLE "employees"
        ADD COLUMN IF NOT EXISTS "routing_branch_code" character varying(9),
        ADD COLUMN IF NOT EXISTS "pf_enabled" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "default_salary" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "default_cash_amount" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "default_income_tax" numeric(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "project_location" character varying(150)
    `);

    // 2. Editable Payroll Settings (60% / 30% / 10% / 7% / 30-day divisor / BEFTN Tx Code)
    await q.query(`
      CREATE TABLE IF NOT EXISTS "payroll_settings" (
        "id" integer NOT NULL DEFAULT 1,
        "month_divisor" integer NOT NULL DEFAULT 30,
        "basic_percent" numeric(5,2) NOT NULL DEFAULT 60,
        "house_rent_percent" numeric(5,2) NOT NULL DEFAULT 30,
        "medical_percent" numeric(5,2) NOT NULL DEFAULT 10,
        "pf_percent" numeric(5,2) NOT NULL DEFAULT 7,
        "beftn_tx_code" character varying(10) NOT NULL DEFAULT '22',
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_payroll_settings" PRIMARY KEY ("id"),
        CONSTRAINT "chk_ps_single_row" CHECK (id = 1)
      )
    `);
    await q.query(`
      INSERT INTO "payroll_settings" ("id", "month_divisor", "basic_percent", "house_rent_percent", "medical_percent", "pf_percent", "beftn_tx_code")
      VALUES (1, 30, 60, 30, 10, 7, '22')
      ON CONFLICT ("id") DO NOTHING
    `);

    // 3. Real-world formula breakdown columns on payslips
    await q.query(`
      ALTER TABLE "payslips"
        ADD COLUMN IF NOT EXISTS "salary" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "spl_allowance" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "payable_days" numeric(5,2) NOT NULL DEFAULT 30,
        ADD COLUMN IF NOT EXISTS "weekend_holiday_days" numeric(5,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "leave_enjoy_days" numeric(5,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "basic_amount" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "house_rent_amount" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "medical_amount" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "arrear_amount" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "others_amount" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "pf_enabled" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "pf_employee" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "pf_employer_contribution" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "loan_advance" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "income_tax" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "administrative_deduction" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "cash_amount" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "bank_amount" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "mobile_bill" numeric(12,2) NOT NULL DEFAULT 0
    `);

    // 4. Pay run summary split & divisor
    await q.query(`
      ALTER TABLE "pay_runs"
        ADD COLUMN IF NOT EXISTS "month_divisor" integer NOT NULL DEFAULT 30,
        ADD COLUMN IF NOT EXISTS "total_cash" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "total_bank" numeric(14,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "total_pf_contribution" numeric(14,2) NOT NULL DEFAULT 0
    `);

    // 5. Align default pay components with SPL real-world 60/30/10/7 percentages
    await q.query(`UPDATE "pay_components" SET "default_value" = 60, "percent_base" = 'gross' WHERE "code" = 'BASIC'`);
    await q.query(`UPDATE "pay_components" SET "default_value" = 30, "percent_base" = 'gross' WHERE "code" = 'HRA'`);
    await q.query(`UPDATE "pay_components" SET "default_value" = 10, "percent_base" = 'gross' WHERE "code" = 'MED'`);
    await q.query(`UPDATE "pay_components" SET "default_value" = 7, "percent_base" = 'gross' WHERE "code" = 'PF'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "payroll_settings"`);
  }
}
