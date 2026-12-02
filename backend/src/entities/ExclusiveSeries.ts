import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/**
 * A series of a supplier granted in exclusive to a client, with the decision
 * it comes from (e.g. "Cersaie 2027") and until when it holds.
 */
@Entity('exclusive_series')
@Index(['client_id'])
@Index(['company_id'])
export class ExclusiveSeries {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  client_id: string;

  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'varchar', length: 200 })
  series: string;

  /** Where or when it was decided, e.g. "Cersaie 2027" */
  @Column({ type: 'varchar', length: 200, nullable: true })
  decision: string | null;

  @Column({ type: 'date', nullable: true })
  valid_to: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'uuid', nullable: true })
  created_by_user_id: string | null;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}
