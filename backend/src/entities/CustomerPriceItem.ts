import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Client } from './Client';
import { Company } from './Company';

/**
 * One row of the "Prezzi clienti" card of a client: what the client bought
 * (kind = purchase), its agreed net price for a series (net_price) or an
 * offer made to it (offer). Rows come from the client's Excel files or are
 * written by hand; from 2027 purchases are read from the invoices instead.
 */
@Entity('customer_price_items')
@Index(['client_id', 'kind'])
@Index(['company_id'])
export class CustomerPriceItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  client_id: string;

  // purchase | net_price | offer | cited (price quoted inside a text: email, trip report, project)
  @Column({ type: 'varchar', default: 'purchase' })
  kind: string;

  // Supplier of the app, when the name in the file matches one
  @Column({ type: 'uuid', nullable: true })
  company_id: string | null;

  // Supplier as written in the file (kept when it matches no company)
  @Column({ type: 'varchar', nullable: true })
  supplier_name: string | null;

  @Column({ type: 'varchar', nullable: true })
  series: string | null;

  // Article / colour
  @Column({ type: 'varchar', nullable: true })
  article: string | null;

  @Column({ type: 'varchar', nullable: true })
  finish: string | null;

  @Column({ type: 'varchar', nullable: true })
  size: string | null;

  @Column({ type: 'varchar', nullable: true })
  thickness: string | null;

  // Supplier article code, when the file has it
  @Column({ type: 'varchar', nullable: true })
  article_code: string | null;

  // Where the price comes from: LISTINO, FATTURATO, OFFERTA, QUOTAZIONE, PROGETTO, TESTO …
  @Column({ type: 'varchar', nullable: true })
  price_source: string | null;

  @Column({ type: 'decimal', precision: 14, scale: 4, nullable: true })
  price: number | null;

  // Special price for a project, when there is one
  @Column({ type: 'decimal', precision: 14, scale: 4, nullable: true })
  project_price: number | null;

  @Column({ type: 'varchar', nullable: true })
  unit: string | null;

  @Column({ type: 'varchar', default: 'EUR' })
  currency: string;

  // Last shipment (purchase), date of the offer or of the price (net_price/offer)
  @Column({ type: 'date', nullable: true })
  date: string | null;

  // Quantity bought per year, e.g. { "2024": 366, "2025": 604 }
  @Column({ type: 'jsonb', nullable: true })
  quantities: Record<string, number> | null;

  // Offers: quantity as written (e.g. "8000 M2"), total, type and project
  @Column({ type: 'varchar', nullable: true })
  quantity_text: string | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, nullable: true })
  total_amount: number | null;

  @Column({ type: 'varchar', nullable: true })
  offer_type: string | null;

  // Kind of price, as on the invoice lines: retail | progetto | promozionale | da_verificare.
  // Empty on rows imported before it existed: then it is read from offer_type, else "da verificare".
  @Column({ type: 'varchar', nullable: true })
  price_type: string | null;

  @Column({ type: 'varchar', nullable: true })
  project_name: string | null;

  @Column({ type: 'varchar', nullable: true })
  project_number: string | null;

  @Column({ type: 'varchar', nullable: true })
  project_phase: string | null;

  @Column({ type: 'date', nullable: true })
  delivery_date: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  // excel | manual
  @Column({ type: 'varchar', default: 'manual' })
  source: string;

  @Column({ type: 'uuid', nullable: true })
  import_id: string | null;

  @Column({ type: 'varchar', nullable: true })
  sheet_name: string | null;

  // Lower-case text of all descriptive fields, for the search
  @Column({ type: 'text', nullable: true })
  search_text: string | null;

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
