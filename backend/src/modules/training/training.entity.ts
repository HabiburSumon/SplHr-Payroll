import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Attendance, TrainingCategory, TrainingEvaluation, TrainingNature, TrainingSource, TrainingStatus } from '../../common/hr';
import { Employee } from '../employees/employee.entity';
import { BusinessConcern } from '../organisation/organisation.entity';

@Entity('training_sessions')
export class TrainingSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 20 })
  sessionNo: string;

  @Column({ type: 'varchar', length: 200 })
  topic: string;

  @Index()
  @Column({ type: 'varchar', length: 20 })
  category: TrainingCategory;

  @Index()
  @Column({ type: 'date' })
  trainingDate: string;

  /** Hours each attendee earns. */
  @Column({ type: 'numeric', precision: 5, scale: 2, transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  durationHours: number;

  @Column({ type: 'varchar', length: 150 })
  trainer: string;

  @Column({ type: 'varchar', length: 10 })
  source: TrainingSource;

  @Column({ type: 'varchar', length: 12 })
  nature: TrainingNature;

  @Column({ type: 'varchar', length: 12, default: TrainingStatus.PLANNED })
  status: TrainingStatus;

  @Column({ type: 'uuid', nullable: true })
  businessId: string | null;
  @ManyToOne(() => BusinessConcern, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'business_id' })
  business: BusinessConcern | null;

  /** "Business impact" in the effectiveness assessment. */
  @Column({ type: 'text', nullable: true })
  businessImpact: string | null;

  /** null = decide automatically from score gain and feedback. */
  @Column({ type: 'boolean', nullable: true })
  followUpRequired: boolean | null;

  @Column({ type: 'text', nullable: true })
  remarks: string | null;

  @OneToMany(() => TrainingParticipant, (p) => p.session)
  participants: TrainingParticipant[];

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('training_participants')
@Index(['sessionId', 'employeeId'], { unique: true })
export class TrainingParticipant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  sessionId: string;
  @ManyToOne(() => TrainingSession, (s) => s.participants, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'session_id' })
  session: TrainingSession;

  @Index()
  @Column({ type: 'uuid' })
  employeeId: string;
  @ManyToOne(() => Employee, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ type: 'varchar', length: 10, default: Attendance.PRESENT })
  attendance: Attendance;

  @Column({ type: 'int', nullable: true })
  preScore: number | null;
  @Column({ type: 'int', nullable: true })
  postScore: number | null;

  /** Participant's feedback about the training, 0-100. */
  @Column({ type: 'int', nullable: true })
  feedbackScore: number | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  evaluation: TrainingEvaluation | null;

  @Column({ type: 'text', nullable: true })
  remarks: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
