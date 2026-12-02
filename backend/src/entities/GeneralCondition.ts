import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

/**
 * General conditions published once by a supplier (e.g. "Cersaie 2027") and
 * shown in the card of every client of that supplier, including later ones.
 */
@Entity('general_conditions')
@Index(['company_id'])
export class GeneralCondition {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  company_id: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'date', nullable: true })
  valid_from: string | null;

  @Column({ type: 'date', nullable: true })
  valid_to: string | null;

  @Column({ type: 'text', nullable: true })
  content: string | null;

  // Files attached to the conditions: [{ id, filename, file_size, s3_key, content_type, uploaded_by, created_at }]
  @Column({ type: 'jsonb', default: () => "'[]'::jsonb" })
  attachments: any[];

  @Column({ type: 'uuid', nullable: true })
  created_by_user_id: string | null;

  @Column({ type: 'uuid', nullable: true })
  updated_by_user_id: string | null;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}
