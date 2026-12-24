import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Department } from '../departments/department.entity';
import { Grade } from '../designations/grade.entity';
import { Employee } from '../employees/employee.entity';
import { BusinessConcern } from '../organisation/organisation.entity';
import type { PayCalcType, PayComponentCategory, PayRunStatus, PaymentMethod, PercentBase } from './payroll.util';

const numCol = {
  to: (v: number | null | undefined) => v ?? 0,
  from: (v: string | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v)),
};

@Entity('payroll_settings')
export class PayrollSetting {
  @PrimaryColumn({ type: 'int', default: 1 })
  id: number;

  @Column({ name: 'month_divisor', type: 'int', default: 30 })
  monthDivisor: number;

  @Column({ name: 'basic_percent', type: 'numeric', precision: 5, scale: 2, default: 60, transformer: numCol })
  basicPercent: number;

  @Column({ name: 'house_rent_percent', type: 'numeric', precision: 5, scale: 2, default: 30, transformer: numCol })
  houseRentPercent: number;

  @Column({ name: 'medical_percent', type: 'numeric', precision: 5, scale: 2, default: 10, transformer: numCol })
  medicalPercent: number;

  @Column({ name: 'pf_percent', type: 'numeric', precision: 5, scale: 2, default: 7, transformer: numCol })
  pfPercent: number;

  @Column({ name: 'beftn_tx_code', type: 'varchar', length: 10, default: '22' })
  beftnTxCode: string;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('pay_components')
export class PayComponent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 30 })
  code: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 15 })
  category: PayComponentCategory;

  @Column({ name: 'calc_type', type: 'varchar', length: 15, default: 'fixed' })
  calcType: PayCalcType;

  @Column({ name: 'default_value', type: 'numeric', precision: 12, scale: 2, default: 0, transformer: numCol })
  defaultValue: number;

  @Column({ name: 'percent_base', type: 'varchar', length: 15, nullable: true })
  percentBase: PercentBase | null;

  @Column({ name: 'is_taxable', type: 'boolean', default: true })
  isTaxable: boolean;

  @Column({ name: 'is_system', type: 'boolean', default: false })
  isSystem: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 100 })
  sortOrder: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('grade_salary_scales')
export class GradeSalaryScale {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ name: 'grade_id', type: 'uuid' })
  gradeId: string;

  @ManyToOne(() => Grade, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'grade_id' })
  grade: Grade;

  @Column({ name: 'default_gross', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  defaultGross: number;

  @Column({ name: 'basic_percent', type: 'numeric', precision: 5, scale: 2, default: 50, transformer: numCol })
  basicPercent: number;

  @Column({ name: 'house_rent_percent', type: 'numeric', precision: 5, scale: 2, default: 25, transformer: numCol })
  houseRentPercent: number;

  @Column({ name: 'medical_percent', type: 'numeric', precision: 5, scale: 2, default: 10, transformer: numCol })
  medicalPercent: number;

  @Column({ name: 'conveyance_fixed', type: 'numeric', precision: 12, scale: 2, default: 0, transformer: numCol })
  conveyanceFixed: number;

  @Column({ name: 'pf_percent', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  pfPercent: number;

  @Column({ name: 'tax_percent', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  taxPercent: number;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('salary_structures')
@Index(['employeeId', 'isActive'])
export class SalaryStructure {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;

  @ManyToOne(() => Employee, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ name: 'gross_salary', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  grossSalary: number;

  @Column({ name: 'basic_salary', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  basicSalary: number;

  @Column({ name: 'total_allowances', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  totalAllowances: number;

  @Column({ name: 'total_deductions', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  totalDeductions: number;

  @Column({ name: 'net_salary', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  netSalary: number;

  @Column({ name: 'payment_method', type: 'varchar', length: 20, default: 'bank_transfer' })
  paymentMethod: PaymentMethod;

  @Column({ name: 'effective_from', type: 'date' })
  effectiveFrom: string;

  @Column({ name: 'effective_to', type: 'date', nullable: true })
  effectiveTo: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @OneToMany(() => SalaryStructureItem, (i) => i.structure, { cascade: true })
  items: SalaryStructureItem[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('salary_structure_items')
export class SalaryStructureItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'structure_id', type: 'uuid' })
  structureId: string;

  @ManyToOne(() => SalaryStructure, (s) => s.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'structure_id' })
  structure: SalaryStructure;

  @Column({ name: 'component_id', type: 'uuid' })
  componentId: string;

  @ManyToOne(() => PayComponent, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'component_id' })
  component: PayComponent;

  @Column({ type: 'varchar', length: 30 })
  code: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 15 })
  category: PayComponentCategory;

  @Column({ name: 'calc_type', type: 'varchar', length: 15 })
  calcType: PayCalcType;

  @Column({ name: 'rate_or_amount', type: 'numeric', precision: 12, scale: 2, default: 0, transformer: numCol })
  rateOrAmount: number;

  @Column({ name: 'percent_base', type: 'varchar', length: 15, nullable: true })
  percentBase: PercentBase | null;

  @Column({ name: 'computed_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  computedAmount: number;

  @Column({ name: 'is_taxable', type: 'boolean', default: true })
  isTaxable: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 100 })
  sortOrder: number;
}

@Entity('pay_runs')
@Index(['month', 'status'])
export class PayRun {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ name: 'run_no', type: 'varchar', length: 30 })
  runNo: string;

  @Column({ type: 'char', length: 7 })
  month: string;

  @Column({ name: 'business_id', type: 'uuid', nullable: true })
  businessId: string | null;

  @ManyToOne(() => BusinessConcern, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'business_id' })
  business: BusinessConcern | null;

  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId: string | null;

  @ManyToOne(() => Department, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'department_id' })
  department: Department | null;

  @Column({ type: 'varchar', length: 20, default: 'draft' })
  status: PayRunStatus;

  @Column({ name: 'payment_date', type: 'date', nullable: true })
  paymentDate: string | null;

  @Column({ name: 'working_days', type: 'int', default: 22 })
  workingDays: number;

  @Column({ name: 'month_divisor', type: 'int', default: 30 })
  monthDivisor: number;

  @Column({ name: 'total_cash', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  totalCash: number;

  @Column({ name: 'total_bank', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  totalBank: number;

  @Column({ name: 'total_pf_contribution', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  totalPfContribution: number;

  @Column({ name: 'include_on_notice', type: 'boolean', default: true })
  includeOnNotice: boolean;

  @Column({ name: 'include_separated_settlement', type: 'boolean', default: true })
  includeSeparatedSettlement: boolean;

  @Column({ name: 'include_conveyance', type: 'boolean', default: true })
  includeConveyance: boolean;

  @Column({ name: 'conveyance_taxable', type: 'boolean', default: false })
  conveyanceTaxable: boolean;

  @Column({ name: 'employee_count', type: 'int', default: 0 })
  employeeCount: number;

  @Column({ name: 'total_gross', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  totalGross: number;

  @Column({ name: 'total_deductions', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  totalDeductions: number;

  @Column({ name: 'total_net', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  totalNet: number;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'approved_by', type: 'uuid', nullable: true })
  approvedBy: string | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @Column({ name: 'paid_by', type: 'uuid', nullable: true })
  paidBy: string | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  @Column({ name: 'locked_by', type: 'uuid', nullable: true })
  lockedBy: string | null;

  @Column({ name: 'locked_at', type: 'timestamptz', nullable: true })
  lockedAt: Date | null;

  @OneToMany(() => Payslip, (p) => p.payRun)
  payslips: Payslip[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

export interface PayslipSnapshot {
  employeeNo: string;
  name: string;
  email: string | null;
  business: string | null;
  businessCode: string | null;
  department: string | null;
  designation: string | null;
  grade: string | null;
  employmentType: string;
  employeeStatus: string;
  joiningDate: string;
  confirmationDate?: string | null;
  projectName?: string | null;
  bankName: string | null;
  bankBranch: string | null;
  bankAccountName: string | null;
  bankAccountMasked: string | null;
  routingBranchCode?: string | null;
}

@Entity('payslips')
@Index(['payRunId', 'employeeId'], { unique: true })
@Index(['employeeId', 'month'])
@Index(['month', 'payStatus'])
export class Payslip {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ name: 'payslip_no', type: 'varchar', length: 30 })
  payslipNo: string;

  @Column({ name: 'pay_run_id', type: 'uuid' })
  payRunId: string;

  @ManyToOne(() => PayRun, (r) => r.payslips, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'pay_run_id' })
  payRun: PayRun;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;

  @ManyToOne(() => Employee, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ type: 'jsonb' })
  snapshot: PayslipSnapshot;

  @Column({ type: 'char', length: 7 })
  month: string;

  @Column({ name: 'working_days', type: 'int', default: 22 })
  workingDays: number;

  @Column({ name: 'present_days', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  presentDays: number;

  @Column({ name: 'unpaid_leave_days', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  unpaidLeaveDays: number;

  @Column({ name: 'absent_days', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  absentDays: number;

  @Column({ name: 'late_days', type: 'int', default: 0 })
  lateDays: number;

  @Column({ name: 'overtime_hours', type: 'numeric', precision: 6, scale: 2, default: 0, transformer: numCol })
  overtimeHours: number;

  @Column({ name: 'conveyance_amount', type: 'numeric', precision: 12, scale: 2, default: 0, transformer: numCol })
  conveyanceAmount: number;

  @Column({ name: 'salary', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  salary: number;

  @Column({ name: 'spl_allowance', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  splAllowance: number;

  @Column({ name: 'payable_days', type: 'numeric', precision: 5, scale: 2, default: 30, transformer: numCol })
  payableDays: number;

  @Column({ name: 'weekend_holiday_days', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  weekendHolidayDays: number;

  @Column({ name: 'leave_enjoy_days', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  leaveEnjoyDays: number;

  @Column({ name: 'basic_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  basicAmount: number;

  @Column({ name: 'house_rent_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  houseRentAmount: number;

  @Column({ name: 'medical_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  medicalAmount: number;

  @Column({ name: 'arrear_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  arrearAmount: number;

  @Column({ name: 'others_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  othersAmount: number;

  @Column({ name: 'pf_enabled', type: 'boolean', default: false })
  pfEnabled: boolean;

  @Column({ name: 'pf_employee', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  pfEmployee: number;

  @Column({ name: 'pf_employer_contribution', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  pfEmployerContribution: number;

  @Column({ name: 'loan_advance', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  loanAdvance: number;

  @Column({ name: 'income_tax', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  incomeTax: number;

  @Column({ name: 'administrative_deduction', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  administrativeDeduction: number;

  @Column({ name: 'cash_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  cashAmount: number;

  @Column({ name: 'bank_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  bankAmount: number;

  @Column({ name: 'mobile_bill', type: 'numeric', precision: 12, scale: 2, default: 0, transformer: numCol })
  mobileBill: number;

  @Column({ name: 'gross_earnings', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  grossEarnings: number;

  @Column({ name: 'total_deductions', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  totalDeductions: number;

  @Column({ name: 'net_pay', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  netPay: number;

  @Column({ name: 'payment_method', type: 'varchar', length: 20, default: 'bank_transfer' })
  paymentMethod: PaymentMethod;

  @Column({ name: 'payment_date', type: 'date', nullable: true })
  paymentDate: string | null;

  @Column({ name: 'pay_status', type: 'varchar', length: 20, default: 'draft' })
  payStatus: PayRunStatus;

  @Column({ name: 'is_final_settlement', type: 'boolean', default: false })
  isFinalSettlement: boolean;

  @Column({ type: 'jsonb', default: [] })
  flags: string[];

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @OneToMany(() => PayslipItem, (i) => i.payslip, { cascade: true })
  items: PayslipItem[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('payslip_items')
export class PayslipItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'payslip_id', type: 'uuid' })
  payslipId: string;

  @ManyToOne(() => Payslip, (p) => p.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'payslip_id' })
  payslip: Payslip;

  @Column({ name: 'component_id', type: 'uuid', nullable: true })
  componentId: string | null;

  @Column({ type: 'varchar', length: 30 })
  code: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ type: 'varchar', length: 15 })
  category: PayComponentCategory;

  @Column({ type: 'numeric', precision: 14, scale: 2, default: 0, transformer: numCol })
  amount: number;

  @Column({ name: 'is_taxable', type: 'boolean', default: true })
  isTaxable: boolean;

  @Column({ name: 'is_adjustment', type: 'boolean', default: false })
  isAdjustment: boolean;

  @Column({ type: 'varchar', length: 20, default: 'structure' })
  source: 'structure' | 'attendance' | 'leave' | 'conveyance' | 'overtime' | 'manual' | 'import';

  @Column({ type: 'varchar', length: 300, nullable: true })
  note: string | null;

  @Column({ name: 'sort_order', type: 'int', default: 100 })
  sortOrder: number;
}
