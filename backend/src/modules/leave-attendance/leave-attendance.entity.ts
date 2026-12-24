import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Employee } from '../employees/employee.entity';
import {
  AccrualMethod,
  ApprovalStatus,
  AttendanceSource,
  AttendanceStatus,
  CorrectionKind,
  HolidayType,
  LeaveStatus,
  LeaveType,
} from '../../common/hr';

const numCol = { to: (v: number) => v, from: (v: string) => Number(v) };

@Entity('leave_requests')
@Index(['employeeId', 'status'])
@Index(['fromDate', 'toDate'])
export class LeaveRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;
  @ManyToOne(() => Employee, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Index()
  @Column({ name: 'type', type: 'varchar', length: 15 })
  type: LeaveType;

  @Column({ name: 'from_date', type: 'date' })
  fromDate: string;

  @Column({ name: 'to_date', type: 'date' })
  toDate: string;

  @Column({ name: 'days', type: 'numeric', precision: 5, scale: 2, transformer: numCol })
  days: number;

  @Column({ name: 'requested_days', type: 'numeric', precision: 5, scale: 2, nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) } })
  requestedDays: number | null;

  @Column({ name: 'approved_from_date', type: 'date', nullable: true })
  approvedFromDate: string | null;

  @Column({ name: 'approved_to_date', type: 'date', nullable: true })
  approvedToDate: string | null;

  @Column({ name: 'is_half_day', type: 'boolean', default: false })
  isHalfDay: boolean;

  @Column({ name: 'half_day_period', type: 'varchar', length: 15, nullable: true })
  halfDayPeriod: 'first_half' | 'second_half' | null;

  @Column({ name: 'attachment_url', type: 'varchar', length: 500, nullable: true })
  attachmentUrl: string | null;

  @Column({ name: 'status', type: 'varchar', length: 15, default: LeaveStatus.PENDING })
  status: LeaveStatus;

  @Column({ name: 'approval_level', type: 'int', default: 0 })
  approvalLevel: number;

  @Column({ name: 'required_levels', type: 'int', default: 2 })
  requiredLevels: number;

  @Column({ name: 'l1_approved_by', type: 'uuid', nullable: true })
  l1ApprovedBy: string | null;

  @Column({ name: 'l1_approved_at', type: 'timestamptz', nullable: true })
  l1ApprovedAt: Date | null;

  @Column({ name: 'l1_approved_days', type: 'numeric', precision: 5, scale: 2, nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) } })
  l1ApprovedDays: number | null;

  @Column({ name: 'l1_note', type: 'text', nullable: true })
  l1Note: string | null;

  @Column({ name: 'l2_approved_by', type: 'uuid', nullable: true })
  l2ApprovedBy: string | null;

  @Column({ name: 'l2_approved_at', type: 'timestamptz', nullable: true })
  l2ApprovedAt: Date | null;

  @Column({ name: 'l2_note', type: 'text', nullable: true })
  l2Note: string | null;

  @Column({ name: 'reason', type: 'text', nullable: true })
  reason: string | null;

  @Column({ name: 'approved_by', type: 'uuid', nullable: true })
  approvedBy: string | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @Column({ name: 'rejected_by', type: 'uuid', nullable: true })
  rejectedBy: string | null;

  @Column({ name: 'rejection_reason', type: 'text', nullable: true })
  rejectionReason: string | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('leave_balances')
@Index(['employeeId', 'year', 'type'], { unique: true })
export class LeaveBalance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;
  @ManyToOne(() => Employee, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Index()
  @Column({ name: 'year', type: 'int' })
  year: number;

  @Index()
  @Column({ name: 'type', type: 'varchar', length: 15 })
  type: LeaveType;

  @Column({ name: 'entitled', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  entitled: number;

  @Column({ name: 'carried_forward', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  carriedForward: number;

  @Column({ name: 'taken', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  taken: number;

  @Column({ name: 'balance', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  balance: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('attendance_records')
@Index(['employeeId', 'date'], { unique: true })
@Index(['date'])
export class AttendanceRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;
  @ManyToOne(() => Employee, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Index()
  @Column({ name: 'date', type: 'date' })
  date: string;

  @Column({ name: 'status', type: 'varchar', length: 12, default: AttendanceStatus.PRESENT })
  status: AttendanceStatus;

  @Column({ name: 'shift_id', type: 'uuid', nullable: true })
  shiftId: string | null;

  @Column({ name: 'source', type: 'varchar', length: 15, default: AttendanceSource.MANUAL })
  source: AttendanceSource;

  @Column({ name: 'check_in', type: 'time', nullable: true })
  checkIn: string | null;

  @Column({ name: 'check_out', type: 'time', nullable: true })
  checkOut: string | null;

  @Column({ name: 'check_in_ip', type: 'varchar', length: 64, nullable: true })
  checkInIp: string | null;

  @Column({ name: 'check_in_location', type: 'varchar', length: 255, nullable: true })
  checkInLocation: string | null;

  @Column({ name: 'check_out_ip', type: 'varchar', length: 64, nullable: true })
  checkOutIp: string | null;

  @Column({ name: 'check_out_location', type: 'varchar', length: 255, nullable: true })
  checkOutLocation: string | null;

  @Column({ name: 'work_hours', type: 'numeric', precision: 4, scale: 2, default: 0, transformer: numCol })
  workHours: number;

  @Column({ name: 'overtime_hours', type: 'numeric', precision: 4, scale: 2, default: 0, transformer: numCol })
  overtimeHours: number;

  @Column({ name: 'late_minutes', type: 'int', default: 0 })
  lateMinutes: number;

  @Column({ name: 'early_leave_minutes', type: 'int', default: 0 })
  earlyLeaveMinutes: number;

  @Column({ name: 'is_exempt', type: 'boolean', default: false })
  isExempt: boolean;

  @Column({ name: 'exemption_reason', type: 'varchar', length: 100, nullable: true })
  exemptionReason: string | null;

  @Column({ name: 'leave_request_id', type: 'uuid', nullable: true })
  leaveRequestId: string | null;
  @ManyToOne(() => LeaveRequest, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'leave_request_id' })
  leaveRequest: LeaveRequest | null;

  @Column({ name: 'remarks', type: 'text', nullable: true })
  remarks: string | null;

  @Column({ name: 'recorded_by', type: 'uuid', nullable: true })
  recordedBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('shifts')
export class Shift {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 30, unique: true })
  code: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ name: 'start_time', type: 'varchar', length: 8 })
  startTime: string;

  @Column({ name: 'end_time', type: 'varchar', length: 8 })
  endTime: string;

  @Column({ name: 'grace_minutes', type: 'int', default: 15 })
  graceMinutes: number;

  @Column({ name: 'break_minutes', type: 'int', default: 60 })
  breakMinutes: number;

  @Column({ name: 'weekly_off_days', type: 'jsonb', default: [5, 6] })
  weeklyOffDays: number[];

  @Column({ name: 'is_night_shift', type: 'boolean', default: false })
  isNightShift: boolean;

  @Column({ name: 'is_rotating', type: 'boolean', default: false })
  isRotating: boolean;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('shift_assignments')
export class ShiftAssignment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;
  @ManyToOne(() => Employee, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ name: 'shift_id', type: 'uuid' })
  shiftId: string;
  @ManyToOne(() => Shift, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'shift_id' })
  shift: Shift;

  @Column({ name: 'effective_from', type: 'date' })
  effectiveFrom: string;

  @Column({ name: 'effective_to', type: 'date', nullable: true })
  effectiveTo: string | null;

  @Column({ name: 'assigned_by', type: 'uuid', nullable: true })
  assignedBy: string | null;

  @Column({ type: 'text', nullable: true })
  remarks: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('shift_swap_requests')
export class ShiftSwapRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;
  @ManyToOne(() => Employee, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ name: 'target_employee_id', type: 'uuid', nullable: true })
  targetEmployeeId: string | null;
  @ManyToOne(() => Employee, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'target_employee_id' })
  targetEmployee: Employee | null;

  @Column({ name: 'requested_shift_id', type: 'uuid' })
  requestedShiftId: string;
  @ManyToOne(() => Shift, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'requested_shift_id' })
  requestedShift: Shift;

  @Column({ name: 'swap_date', type: 'date' })
  swapDate: string;

  @Column({ name: 'end_date', type: 'date', nullable: true })
  endDate: string | null;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'varchar', length: 15, default: ApprovalStatus.PENDING })
  status: ApprovalStatus;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'review_note', type: 'text', nullable: true })
  reviewNote: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('holidays')
export class Holiday {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Index()
  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'varchar', length: 20, default: HolidayType.NATIONAL })
  type: HolidayType;

  @Column({ type: 'varchar', length: 150, nullable: true })
  location: string | null;

  @Column({ name: 'is_working_holiday', type: 'boolean', default: false })
  isWorkingHoliday: boolean;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('leave_type_configs')
export class LeaveTypeConfig {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  type: LeaveType;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ name: 'is_paid', type: 'boolean', default: true })
  isPaid: boolean;

  @Column({ name: 'yearly_entitlement', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  yearlyEntitlement: number;

  @Column({ name: 'accrual_method', type: 'varchar', length: 20, default: AccrualMethod.ANNUAL_UPFRONT })
  accrualMethod: AccrualMethod;

  @Column({ name: 'carry_forward_limit', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  carryForwardLimit: number;

  @Column({ type: 'boolean', default: false })
  encashable: boolean;

  @Column({ name: 'encashment_limit', type: 'numeric', precision: 5, scale: 2, default: 0, transformer: numCol })
  encashmentLimit: number;

  @Column({ name: 'eligible_gender', type: 'varchar', length: 10, default: 'all' })
  eligibleGender: 'all' | 'female' | 'male';

  @Column({ name: 'eligible_employment_types', type: 'jsonb', default: ['permanent', 'probation', 'contractual', 'part_time', 'intern'] })
  eligibleEmploymentTypes: string[];

  @Column({ name: 'min_service_months', type: 'int', default: 0 })
  minServiceMonths: number;

  @Column({ name: 'allow_negative_balance', type: 'boolean', default: false })
  allowNegativeBalance: boolean;

  @Column({ name: 'requires_attachment', type: 'boolean', default: false })
  requiresAttachment: boolean;

  @Column({ name: 'employee_group', type: 'varchar', length: 120, nullable: true })
  employeeGroup: string | null;

  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId: string | null;

  @Column({ name: 'employment_type', type: 'varchar', length: 20, nullable: true })
  employmentType: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('overtime_rules')
export class OvertimeRule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column({ name: 'employment_type', type: 'varchar', length: 20, nullable: true })
  employmentType: string | null;

  @Column({ name: 'weekday_rate', type: 'numeric', precision: 4, scale: 2, default: 1.5, transformer: numCol })
  weekdayRate: number;

  @Column({ name: 'weekend_rate', type: 'numeric', precision: 4, scale: 2, default: 2.0, transformer: numCol })
  weekendRate: number;

  @Column({ name: 'holiday_rate', type: 'numeric', precision: 4, scale: 2, default: 2.5, transformer: numCol })
  holidayRate: number;

  @Column({ name: 'daily_limit_hours', type: 'numeric', precision: 4, scale: 2, default: 4, transformer: numCol })
  dailyLimitHours: number;

  @Column({ name: 'weekly_limit_hours', type: 'numeric', precision: 5, scale: 2, default: 16, transformer: numCol })
  weeklyLimitHours: number;

  @Column({ name: 'monthly_limit_hours', type: 'numeric', precision: 5, scale: 2, default: 48, transformer: numCol })
  monthlyLimitHours: number;

  @Column({ name: 'late_threshold_count', type: 'int', default: 3 })
  lateThresholdCount: number;

  @Column({ name: 'late_deduction_type', type: 'varchar', length: 20, default: 'leave' })
  lateDeductionType: 'none' | 'leave' | 'salary';

  @Column({ name: 'late_deduction_days', type: 'numeric', precision: 4, scale: 2, default: 1, transformer: numCol })
  lateDeductionDays: number;

  @Column({ name: 'auto_calculate', type: 'boolean', default: true })
  autoCalculate: boolean;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('overtime_requests')
export class OvertimeRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;
  @ManyToOne(() => Employee, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'numeric', precision: 4, scale: 2, transformer: numCol })
  hours: number;

  @Column({ name: 'rate_multiplier', type: 'numeric', precision: 4, scale: 2, default: 1.5, transformer: numCol })
  rateMultiplier: number;

  @Column({ name: 'day_type', type: 'varchar', length: 15, default: 'weekday' })
  dayType: 'weekday' | 'weekend' | 'holiday';

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'varchar', length: 15, default: ApprovalStatus.PENDING })
  status: ApprovalStatus;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'review_note', type: 'text', nullable: true })
  reviewNote: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('attendance_corrections')
export class AttendanceCorrection {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;
  @ManyToOne(() => Employee, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ name: 'attendance_id', type: 'uuid', nullable: true })
  attendanceId: string | null;

  @Column({ type: 'date' })
  date: string;

  @Column({ type: 'varchar', length: 20, default: CorrectionKind.CORRECTION })
  kind: CorrectionKind;

  @Column({ name: 'requested_status', type: 'varchar', length: 12, default: AttendanceStatus.PRESENT })
  requestedStatus: AttendanceStatus;

  @Column({ name: 'requested_check_in', type: 'varchar', length: 8, nullable: true })
  requestedCheckIn: string | null;

  @Column({ name: 'requested_check_out', type: 'varchar', length: 8, nullable: true })
  requestedCheckOut: string | null;

  @Column({ type: 'text' })
  reason: string;

  @Column({ type: 'varchar', length: 15, default: ApprovalStatus.PENDING })
  status: ApprovalStatus;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ name: 'review_note', type: 'text', nullable: true })
  reviewNote: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('approval_delegations')
export class ApprovalDelegation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'delegator_user_id', type: 'uuid' })
  delegatorUserId: string;

  @Column({ name: 'delegate_user_id', type: 'uuid' })
  delegateUserId: string;

  @Column({ name: 'from_date', type: 'date' })
  fromDate: string;

  @Column({ name: 'to_date', type: 'date' })
  toDate: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
