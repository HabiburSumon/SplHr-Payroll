import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { EmployeeStatus, EmploymentType, Gender, MaritalStatus } from '../../common/enums';
import { Department } from '../departments/department.entity';
import { Designation } from '../designations/designation.entity';
import { Grade } from '../designations/grade.entity';
import { BusinessConcern, Unit } from '../organisation/organisation.entity';

@Entity('employees')
@Index(['lastName', 'firstName'])
export class Employee {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Auto-generated, e.g. EMP-000123 (HR-EMP-01). */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 20 })
  employeeNo: string;

  @Column({ type: 'varchar', length: 100 })
  firstName: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  lastName: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  photoUrl: string | null;

  @Column({ type: 'date', nullable: true })
  dateOfBirth: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  gender: Gender | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  bloodGroup: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  religion: string | null;

  @Column({ name: 'marital_status', type: 'varchar', length: 20, nullable: true })
  maritalStatus: MaritalStatus | null;

  @Column({ name: 'spouse_name', type: 'varchar', length: 150, nullable: true })
  spouseName: string | null;

  /** AES-256-GCM encrypted. Plaintext is never stored. */
  @Column({ type: 'text', nullable: true, select: false })
  nidEncrypted: string | null;

  /** HMAC of the NID for uniqueness checks. */
  @Index({ unique: true, where: '"nid_hash" IS NOT NULL' })
  @Column({ type: 'varchar', length: 64, nullable: true, select: false })
  nidHash: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  personalEmail: string | null;

  @Index({ unique: true, where: '"work_email" IS NOT NULL AND "deleted_at" IS NULL' })
  @Column({ type: 'varchar', length: 255, nullable: true })
  workEmail: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string | null;

  @Column({ name: 'secondary_phone', type: 'varchar', length: 30, nullable: true })
  secondaryPhone: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  emergencyContactName: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  emergencyContactPhone: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  emergencyContactRelation: string | null;

  @Column({ type: 'text', nullable: true })
  presentAddress: string | null;

  @Column({ type: 'text', nullable: true })
  permanentAddress: string | null;

  /** Tax identification number. */
  @Column({ type: 'varchar', length: 30, nullable: true })
  tin: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  bankName: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  bankBranch: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  bankAccountName: string | null;

  @Column({ name: 'bank_account_number_encrypted', type: 'text', nullable: true, select: false })
  bankAccountNumberEncrypted: string | null;

  @Column({ name: 'routing_branch_code', type: 'varchar', length: 9, nullable: true })
  routingBranchCode: string | null;

  @Column({ name: 'pf_enabled', type: 'boolean', default: false })
  pfEnabled: boolean;

  @Column({ name: 'default_salary', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: { to: (v: number) => v ?? 0, from: (v: string | number) => Number(v ?? 0) } })
  defaultSalary: number;

  @Column({ name: 'default_cash_amount', type: 'numeric', precision: 14, scale: 2, default: 0, transformer: { to: (v: number) => v ?? 0, from: (v: string | number) => Number(v ?? 0) } })
  defaultCashAmount: number;

  @Column({ name: 'default_income_tax', type: 'numeric', precision: 12, scale: 2, default: 0, transformer: { to: (v: number) => v ?? 0, from: (v: string | number) => Number(v ?? 0) } })
  defaultIncomeTax: number;

  @Column({ name: 'project_location', type: 'varchar', length: 150, nullable: true })
  projectLocation: string | null;

  @Column({ type: 'varchar', length: 20 })
  employmentType: EmploymentType;

  @Index()
  @Column({ type: 'varchar', length: 20, default: EmployeeStatus.ACTIVE })
  status: EmployeeStatus;

  @Column({ type: 'date' })
  joiningDate: string;

  @Column({ type: 'date', nullable: true })
  probationEndDate: string | null;

  @Column({ type: 'date', nullable: true })
  confirmationDate: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  workLocation: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  businessId: string | null;

  @ManyToOne(() => BusinessConcern, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'business_id' })
  business: BusinessConcern | null;

  @Column({ type: 'uuid', nullable: true })
  unitId: string | null;

  @ManyToOne(() => Unit, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'unit_id' })
  unit: Unit | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  departmentId: string | null;

  @ManyToOne(() => Department, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'department_id' })
  department: Department | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  designationId: string | null;

  @ManyToOne(() => Designation, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'designation_id' })
  designation: Designation | null;

  @Column({ type: 'uuid', nullable: true })
  gradeId: string | null;

  @ManyToOne(() => Grade, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'grade_id' })
  grade: Grade | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  managerId: string | null;

  @ManyToOne(() => Employee, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'manager_id' })
  manager: Employee | null;

  @OneToMany(() => EmployeeEducation, (e) => e.employee)
  education: EmployeeEducation[];

  @OneToMany(() => EmployeeExperience, (e) => e.employee)
  experience: EmployeeExperience[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  /** Soft delete: records are retained for legal/audit reasons. */
  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}

@Entity('employee_education')
export class EmployeeEducation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  employeeId: string;

  @ManyToOne(() => Employee, (e) => e.education, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ type: 'varchar', length: 150 })
  degree: string;

  @Column({ type: 'varchar', length: 200 })
  institution: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  fieldOfStudy: string | null;

  @Column({ type: 'int', nullable: true })
  passingYear: number | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  result: string | null;
}

@Entity('employee_experience')
export class EmployeeExperience {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  employeeId: string;

  @ManyToOne(() => Employee, (e) => e.experience, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ type: 'varchar', length: 200 })
  company: string;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'date', nullable: true })
  fromDate: string | null;

  @Column({ type: 'date', nullable: true })
  toDate: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;
}

/** Field-level change history for an employee (HR-EMP-05). */
@Entity('employee_changes')
@Index(['employeeId', 'changedAt'])
export class EmployeeChange {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  employeeId: string;

  @ManyToOne(() => Employee, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ type: 'varchar', length: 60 })
  field: string;

  @Column({ type: 'text', nullable: true })
  oldValue: string | null;

  @Column({ type: 'text', nullable: true })
  newValue: string | null;

  @Column({ type: 'uuid', nullable: true })
  changedBy: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  changedByEmail: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  changedAt: Date;
}
