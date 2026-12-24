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
import { Designation } from '../designations/designation.entity';
import { Employee } from '../employees/employee.entity';

const numCol = {
  to: (v: number | null | undefined) => v ?? 0,
  from: (v: string | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v)),
};

@Entity('transport_mode_rules')
export class TransportModeRule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tier_name', type: 'varchar', length: 120 })
  tierName: string;

  @Column({ name: 'designation_keywords', type: 'jsonb', default: [] })
  designationKeywords: string[];

  @Column({ name: 'designation_id', type: 'uuid', nullable: true })
  designationId: string | null;

  @ManyToOne(() => Designation, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'designation_id' })
  designation: Designation | null;

  @Column({ name: 'allowed_modes', type: 'jsonb', default: [] })
  allowedModes: string[];

  @Column({ type: 'int', default: 100 })
  priority: number;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('movement_logs')
@Index(['employeeId', 'logDate'])
export class MovementLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'employee_id', type: 'uuid' })
  employeeId: string;

  @ManyToOne(() => Employee, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'employee_id' })
  employee: Employee;

  @Column({ name: 'log_date', type: 'date' })
  logDate: string;

  @Index()
  @Column({ name: 'project_name', type: 'varchar', length: 150, default: 'Head Office' })
  projectName: string;

  @Column({ name: 'total_amount', type: 'numeric', precision: 12, scale: 2, default: 0, transformer: numCol })
  totalAmount: number;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @OneToMany(() => MovementEntry, (e) => e.log, { cascade: true })
  entries: MovementEntry[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('movement_entries')
export class MovementEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'log_id', type: 'uuid' })
  logId: string;

  @ManyToOne(() => MovementLog, (l) => l.entries, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'log_id' })
  log: MovementLog;

  @Index()
  @Column({ name: 'entry_date', type: 'date' })
  entryDate: string;

  @Column({ name: 'from_location', type: 'varchar', length: 200 })
  fromLocation: string;

  @Column({ name: 'to_location', type: 'varchar', length: 200 })
  toLocation: string;

  @Column({ type: 'varchar', length: 500 })
  purpose: string;

  @Column({ name: 'transport_modes', type: 'jsonb', default: [] })
  transportModes: string[];

  @Column({ name: 'office_vehicle_used', type: 'boolean', default: false })
  officeVehicleUsed: boolean;

  @Column({ name: 'is_fixed_conveyance', type: 'boolean', default: false })
  isFixedConveyance: boolean;

  @Column({ name: 'deviation_note', type: 'varchar', length: 500, nullable: true })
  deviationNote: string | null;

  @Column({ type: 'numeric', precision: 10, scale: 2, default: 0, transformer: numCol })
  amount: number;

  @Column({ name: 'attachment_url', type: 'varchar', length: 500, nullable: true })
  attachmentUrl: string | null;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;
}
