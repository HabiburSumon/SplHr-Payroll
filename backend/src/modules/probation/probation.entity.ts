import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ProbationDecision, ProbationStatus } from '../../common/hr';
import { Employee } from '../employees/employee.entity';

export interface ProbationExtension {
  fromEnd: string;
  toEnd: string;
  months: number;
  reason: string;
  decidedOn: string;
  decidedBy: string | null;
}

/** One probation episode per employee (HR "Probation Assessment & Confirmation Tracker"). */
@Entity('probation_records')
export class ProbationRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'uuid' })
  employeeId: string;
  @OneToOne(() => Employee, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ type: 'date' })
  startDate: string;

  @Column({ type: 'int', default: 6 })
  probationMonths: number;

  /** The first end date; never changes. Extensions move endDate only. */
  @Column({ type: 'date' })
  originalEndDate: string;

  @Index()
  @Column({ type: 'date' })
  endDate: string;

  @Index()
  @Column({ type: 'varchar', length: 20, default: ProbationStatus.UNDER_PROBATION })
  status: ProbationStatus;

  /** When the reporting manager's evaluation arrived for the current cycle (null = missing). */
  @Column({ type: 'timestamptz', nullable: true })
  evaluationReceivedAt: Date | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  extensions: ProbationExtension[];

  @Column({ type: 'date', nullable: true })
  confirmationDate: string | null;

  @Column({ type: 'varchar', length: 12, default: 'pending' })
  finalDecision: 'pending' | 'permanent' | 'extended' | 'terminated' | 'resigned';

  /** When the episode ended (confirmed, terminated or resigned). */
  @Column({ type: 'date', nullable: true })
  closedOn: string | null;

  @Column({ type: 'text', nullable: true })
  remarks: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

export const EVAL_AREAS = [
  'jobKnowledge',
  'workQuality',
  'communicationSkill',
  'attendanceDiscipline',
  'teamwork',
  'learningAbility',
  'initiative',
  'overallPerformance',
] as const;
export type EvalArea = (typeof EVAL_AREAS)[number];

@Entity('probation_evaluations')
export class ProbationEvaluation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  probationId: string;
  @ManyToOne(() => ProbationRecord, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'probation_id' })
  probation: ProbationRecord;

  @Column({ type: 'uuid', nullable: true })
  evaluatorUserId: string | null;
  @Column({ type: 'varchar', length: 255, nullable: true })
  evaluatorEmail: string | null;

  /** { jobKnowledge: { rating: 4, comment: '...' }, ... } */
  @Column({ type: 'jsonb' })
  ratings: Record<EvalArea, { rating: number; comment?: string }>;

  @Column({ type: 'varchar', length: 10 })
  recommendation: ProbationDecision;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
