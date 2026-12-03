import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Company } from './Company';

/** One column of the scale: a discount (chain like "45+10"). */
export interface ScheduleTier { discount: string }

/** One product family of the scale, with the commission % for each tier. */
export interface ScheduleCategory {
  id: string;
  name: string;
  // Words that recognise the family on the article code/description. Each entry is one
  // rule; the words of a rule (separated by spaces) must all be there. E.g. "VASCA PIETRA".
  keywords: string[];
  // Commission % per tier (same order as tiers); null = not set
  rates: (number | null)[];
  // Sold at net price: one fixed % whatever the discount
  net_price?: boolean;
  net_rate?: number | null;
  // The family used when nothing else matches
  is_default?: boolean;
}

/** Extra points for a country (e.g. China +3), except some clients. */
export interface ScheduleCountryRule {
  country: string;
  extra_points: number;
  // Client names (or part of them) that do not get the extra
  excluded_clients: string[];
}

export interface ScheduleNote { title: string; text: string }

/**
 * Commission scale of a company ("scala provvigionale"): commission % by product family and
 * by discount tier. When active, the commission of the company's invoices is computed line by
 * line from it instead of the single % of commission_rates.
 */
@Entity('commission_schedules')
export class CommissionSchedule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  company_id: string;

  @Column({ type: 'varchar', nullable: true })
  title: string | null;

  @Column({ type: 'varchar', nullable: true })
  subtitle: string | null;

  @Column({ default: true })
  active: boolean;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  tiers: ScheduleTier[];

  @Column({ type: 'jsonb', default: () => "'[]'" })
  categories: ScheduleCategory[];

  // Beyond the last tier: every `over_step` % of further discount takes `over_minus` points off
  @Column({ type: 'decimal', precision: 5, scale: 2, default: 5 })
  over_step: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 1 })
  over_minus: number;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  country_rules: ScheduleCountryRule[];

  @Column({ type: 'jsonb', default: () => "'[]'" })
  notes: ScheduleNote[];

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  @ManyToOne(() => Company, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'company_id' })
  company: Company;
}
