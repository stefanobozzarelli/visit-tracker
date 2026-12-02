import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, OneToMany } from 'typeorm';
import { Company } from './Company';
import { Client } from './Client';
import { User } from './User';
import { InvoiceLineItem } from './InvoiceLineItem';

export enum InvoiceStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  PROCESSED = 'processed',
  ERROR = 'error'
}

@Entity('invoices')
export class Invoice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  company_id: string;

  @Column({ nullable: true })
  client_id: string;

  @Column({ nullable: true })
  invoice_number: string;

  @Column({ type: 'date', nullable: true })
  invoice_date: Date;

  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  total_amount: number;

  @Column({ default: 'EUR' })
  currency: string;

  @Column({ type: 'enum', enum: InvoiceStatus, default: InvoiceStatus.PENDING })
  status: InvoiceStatus;

  // Empty for invoices entered by hand without a PDF
  @Column()
  s3_key: string;

  // sha256 of the uploaded PDF, to refuse the same file twice
  @Column({ type: 'varchar', nullable: true })
  file_hash: string | null;

  @Column()
  original_filename: string;

  @Column({ default: 0 })
  file_size: number;

  @Column()
  uploaded_by_user_id: string;

  @Column({ type: 'text', nullable: true })
  error_message: string;

  @Column({ type: 'text', nullable: true })
  notes: string;

  // Kind of price of the whole invoice (retail | progetto | promozionale | da_verificare).
  // Lines without their own type follow it; invoices loaded before it existed have none (= da verificare).
  @Column({ type: 'varchar', nullable: true })
  price_type: string | null;

  @Column({ type: 'text', nullable: true })
  raw_extracted_text: string;

  // Recipient as written on the invoice, and a client the AI thinks is probably it (to be confirmed)
  @Column({ type: 'varchar', nullable: true })
  customer_name: string;

  @Column({ type: 'varchar', nullable: true })
  suggested_client_id: string;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  // Relations
  @ManyToOne(() => Company)
  @JoinColumn({ name: 'company_id' })
  company: Company;

  @ManyToOne(() => Client, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'client_id' })
  client: Client;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'uploaded_by_user_id' })
  uploaded_by_user: User;

  @OneToMany(() => InvoiceLineItem, item => item.invoice, { cascade: true })
  items: InvoiceLineItem[];
}
