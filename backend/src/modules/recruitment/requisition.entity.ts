import { Column, CreateDateColumn, DeleteDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { DelayReason, OfferDecision, RecruitmentSource, RequisitionStatus } from '../../common/hr';
import { Department } from '../departments/department.entity';
import { BusinessConcern, Unit } from '../organisation/organisation.entity';

/** One row of the HR "Standard Recruitment KPI Tracker". */
@Entity('requisitions')
@Index(['status', 'requisitionDate'])
export class Requisition {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** REQ-000001 (the tracker's SL column). */
  @Index({ unique: true })
  @Column({ type: 'varchar', length: 20 })
  reqNo: string;

  @Index()
  @Column({ type: 'date' })
  requisitionDate: string;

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
  @Column({ type: 'uuid' })
  departmentId: string;
  @ManyToOne(() => Department, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'department_id' })
  department: Department;

  @Column({ type: 'varchar', length: 150 })
  position: string;

  /** HR's wording: Executive, Mid-Level, Senior... */
  @Column({ type: 'varchar', length: 50, nullable: true })
  gradeLevel: string | null;

  @Column({ type: 'int', default: 1 })
  vacancyQty: number;

  @Column({ type: 'varchar', length: 150 })
  requestedBy: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  recruitmentOwner: string | null;

  /** Feeds the "Open Critical Positions" KPI. */
  @Column({ type: 'boolean', default: false })
  critical: boolean;

  @Column({ type: 'date', nullable: true })
  jobCircularDate: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  source: RecruitmentSource | null;

  @Column({ type: 'date', nullable: true })
  cvShortlistedDate: string | null;
  @Column({ type: 'date', nullable: true })
  firstInterviewDate: string | null;
  @Column({ type: 'date', nullable: true })
  secondInterviewDate: string | null;
  @Column({ type: 'date', nullable: true })
  offerDate: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  offerDecision: OfferDecision | null;

  @Column({ type: 'date', nullable: true })
  joiningDate: string | null;

  @Index()
  @Column({ type: 'varchar', length: 20, default: RequisitionStatus.OPEN })
  status: RequisitionStatus;

  @Column({ type: 'varchar', length: 40, nullable: true })
  delayReason: DelayReason | null;

  @Column({ type: 'text', nullable: true })
  remarks: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
