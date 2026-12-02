import { Entity, PrimaryGeneratedColumn, Column, UpdateDateColumn, Index } from 'typeorm';

/**
 * Retail price list of a client for one article of a supplier ("Listino" in Prezzi clienti).
 * It does not follow every invoice: the first invoiced retail price becomes the list price,
 * a later invoice with a different retail price must be confirmed by hand (or ignored).
 */
@Entity('customer_list_prices')
@Index(['client_id', 'company_id', 'article_key'], { unique: true })
export class CustomerListPrice {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  client_id: string;

  @Column()
  company_id: string;

  // Same article key as the invoice purchases: article id, or "code:<CODE>", or "desc:<description>"
  @Column()
  article_key: string;

  @Column({ type: 'decimal', precision: 14, scale: 4 })
  price: number;

  // Date and invoice the price comes from
  @Column({ type: 'date', nullable: true })
  date: string | null;

  @Column({ type: 'varchar', nullable: true })
  invoice_id: string | null;

  @Column({ type: 'varchar', nullable: true })
  invoice_number: string | null;

  // A different price invoiced up to this day was looked at and ignored
  @Column({ type: 'date', nullable: true })
  checked_until: string | null;

  @Column({ type: 'varchar', nullable: true })
  updated_by_user_id: string | null;

  @UpdateDateColumn()
  updated_at: Date;
}
