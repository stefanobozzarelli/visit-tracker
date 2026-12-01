import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Client } from './Client';

/** One Excel file imported into the "Prezzi clienti" card of a client. */
@Entity('customer_price_imports')
@Index(['client_id'])
export class CustomerPriceImport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  client_id: string;

  @Column({ type: 'varchar' })
  filename: string;

  @Column({ type: 'uuid', nullable: true })
  uploaded_by_user_id: string | null;

  @Column({ type: 'varchar', nullable: true })
  uploaded_by_name: string | null;

  // Rows imported per kind, notes, sheets skipped
  @Column({ type: 'jsonb', nullable: true })
  summary: Record<string, any> | null;

  @CreateDateColumn()
  created_at: Date;

  @ManyToOne(() => Client, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'client_id' })
  client: Client;
}
