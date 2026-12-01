import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Client } from './Client';
import { Company } from './Company';

/**
 * Free text of the "Prezzi clienti" card: quotations and project notes
 * written as text in the client's Excel file, or added by hand.
 */
@Entity('customer_price_notes')
@Index(['client_id'])
export class CustomerPriceNote {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  client_id: string;

  @Column({ type: 'uuid', nullable: true })
  company_id: string | null;

  @Column({ type: 'varchar', nullable: true })
  supplier_name: string | null;

  // quotation | project | other
  @Column({ type: 'varchar', default: 'other' })
  kind: string;

  @Column({ type: 'varchar' })
  title: string;

  @Column({ type: 'text' })
  content: string;

  // excel | manual
  @Column({ type: 'varchar', default: 'manual' })
  source: string;

  @Column({ type: 'uuid', nullable: true })
  import_id: string | null;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @ManyToOne(() => Client, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'client_id' })
  client: Client;

  @ManyToOne(() => Company, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'company_id' })
  company: Company | null;
}
