import { Column, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** The "Month-end review notes" blocks on the HR trackers (observations, challenges, attention areas, actions). */
@Entity('review_notes')
@Index(['module', 'month'], { unique: true })
export class ReviewNote {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 20 })
  module: 'recruitment' | 'probation' | 'training' | 'separation';

  /** YYYY-MM */
  @Column({ type: 'char', length: 7 })
  month: string;

  @Column({ type: 'text', nullable: true })
  keyObservations: string | null;
  @Column({ type: 'text', nullable: true })
  challenges: string | null;
  @Column({ type: 'text', nullable: true })
  attentionAreas: string | null;
  @Column({ type: 'text', nullable: true })
  correctiveActions: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  updatedByEmail: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
