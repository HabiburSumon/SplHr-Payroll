import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { ExitCategory, LeavingReason, SeparationStatus } from '../../common/hr';
import { Employee } from '../employees/employee.entity';

/** What the record shows about the person at the time they left (later edits to the employee must not rewrite history). */
export interface SeparationSnapshot {
  employeeNo: string;
  name: string;
  business: string | null;
  unit: string | null;
  department: string | null;
  designation: string | null;
  grade: string | null;
  manager: string | null;
  joiningDate: string;
}

/** One row of the HR "Detailed Resignation & Separation Record". */
@Entity('separation_records')
export class SeparationRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  employeeId: string;
  @ManyToOne(() => Employee, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ type: 'jsonb' })
  snapshot: SeparationSnapshot;

  @Index()
  @Column({ type: 'varchar', length: 12, default: SeparationStatus.SUBMITTED })
  status: SeparationStatus;

  @Index()
  @Column({ type: 'date' })
  resignationDate: string;

  @Index()
  @Column({ type: 'date' })
  lastWorkingDate: string;

  @Column({ type: 'varchar', length: 40 })
  reasonForLeaving: LeavingReason;

  @Column({ type: 'varchar', length: 12 })
  exitCategory: ExitCategory;

  @Column({ type: 'boolean', default: false })
  replacementRequired: boolean;

  @Column({ type: 'boolean', default: false })
  criticalPosition: boolean;

  @Column({ type: 'boolean', default: false })
  exitInterviewCompleted: boolean;

  @Column({ type: 'text', nullable: true })
  remarks: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ type: 'date', nullable: true })
  completedOn: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
