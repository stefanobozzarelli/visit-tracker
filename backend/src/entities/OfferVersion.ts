import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Offer } from './Offer';

/**
 * A sent version of an offer: a frozen copy of header and rows at the moment it
 * was sent (by email, PDF or otherwise). Later changes to the offer, the price
 * list or the general conditions do not change it.
 */
@Entity('offer_versions')
@Index(['offer_id', 'version_number'], { unique: true })
export class OfferVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  offer_id: string;

  @Column({ type: 'int' })
  version_number: number;

  @Column({ type: 'varchar', default: 'email' })
  channel: string; // email | pdf | altro

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'jsonb' })
  snapshot: any;

  @Column({ type: 'varchar', nullable: true })
  sent_by_user_id: string | null;

  @Column({ type: 'varchar', nullable: true })
  sent_by_name: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  sent_at: Date;

  @ManyToOne(() => Offer, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'offer_id' })
  offer: Offer;
}
