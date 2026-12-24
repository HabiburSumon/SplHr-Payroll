import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Employee } from '../employees/employee.entity';

@Entity('daily_labour_reports')
@Index(['reportDate'])
@Index(['projectName'])
export class DailyLabourReport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'department_id', type: 'uuid', nullable: true })
  departmentId: string | null;

  @Column({ name: 'project_name', type: 'varchar', length: 200 })
  projectName: string;

  @Column({ name: 'location_address', type: 'varchar', length: 300, nullable: true })
  locationAddress: string | null;

  @Column({ name: 'report_date', type: 'date' })
  reportDate: string;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ name: 'total_labour', type: 'int', default: 0 })
  totalLabour: number;

  @Column({
    name: 'total_amount',
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 0,
    transformer: { to: (v: number) => v ?? 0, from: (v: string | number) => Number(v ?? 0) },
  })
  totalAmount: number;

  @Column({ name: 'image_urls', type: 'jsonb', default: [] })
  imageUrls: string[];

  @Column({ name: 'submitted_by_user_id', type: 'uuid', nullable: true })
  submittedByUserId: string | null;

  @Column({ name: 'submitted_by_name', type: 'varchar', length: 150, nullable: true })
  submittedByName: string | null;

  @Column({ name: 'employee_id', type: 'uuid', nullable: true })
  employeeId: string | null;

  @ManyToOne(() => Employee, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee | null;

  @OneToMany(() => DailyLabourItem, (item) => item.report, { cascade: true })
  items: DailyLabourItem[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('daily_labour_items')
export class DailyLabourItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'report_id', type: 'uuid' })
  reportId: string;

  @ManyToOne(() => DailyLabourReport, (r) => r.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'report_id' })
  report: DailyLabourReport;

  @Column({ name: 'labour_type', type: 'varchar', length: 120 })
  labourType: string;

  @Column({ type: 'int', default: 1 })
  count: number;

  @Column({ type: 'varchar', length: 20, default: 'Nos.' })
  unit: string;

  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    default: 0,
    transformer: { to: (v: number) => v ?? 0, from: (v: string | number) => Number(v ?? 0) },
  })
  amount: number;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;
}
