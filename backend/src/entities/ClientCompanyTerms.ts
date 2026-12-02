import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Unique } from 'typeorm';

/**
 * Terms of the relationship between one client and one supplier: exclusive or
 * not, territory, validity and notes. Kept apart from client_companies, which is
 * rewritten every time the client's companies are saved.
 */
@Entity('client_company_terms')
@Unique('UQ_client_company_terms', ['client_id', 'company_id'])
export class ClientCompanyTerms {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  client_id: string;

  @Column({ type: 'uuid' })
  company_id: string;

  /** 'esclusiva' | 'non_esclusiva' | null (not set) */
  @Column({ type: 'varchar', length: 20, nullable: true })
  exclusivity: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  territory: string | null;

  @Column({ type: 'date', nullable: true })
  valid_from: string | null;

  @Column({ type: 'date', nullable: true })
  valid_to: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'uuid', nullable: true })
  updated_by_user_id: string | null;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}
