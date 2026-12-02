import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Client } from './Client';
import { Company } from './Company';
import { Project } from './Project';
import { Article } from './Article';
import { User } from './User';

export const SAMPLE_STATUSES = ['richiesto', 'inviato'] as const;
export type SampleStatus = typeof SAMPLE_STATUSES[number];

/**
 * A sample requested by a client for one supplier, usually for a project.
 * Created from the project page and listed in the client's card.
 */
@Entity('samples')
@Index(['client_id'])
@Index(['project_id'])
export class Sample {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  client_id: string;

  @Column({ type: 'uuid', nullable: true })
  company_id: string | null;

  @Column({ type: 'uuid', nullable: true })
  project_id: string | null;

  // Article from the supplier's price list, when known
  @Column({ type: 'uuid', nullable: true })
  article_id: string | null;

  // Article or free description ("Serie X 60x120 grigio")
  @Column({ type: 'varchar' })
  description: string;

  @Column({ type: 'varchar', nullable: true })
  format: string | null;

  @Column({ type: 'varchar', nullable: true })
  quantity: string | null;

  @Column({ type: 'date', nullable: true })
  requested_date: string | null;

  @Column({ type: 'date', nullable: true })
  sent_date: string | null;

  @Column({ type: 'varchar', default: 'richiesto' })
  status: SampleStatus;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'uuid', nullable: true })
  created_by_user_id: string | null;

  @Column({ type: 'uuid', nullable: true })
  updated_by_user_id: string | null;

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

  @ManyToOne(() => Project, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'project_id' })
  project: Project | null;

  @ManyToOne(() => Article, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'article_id' })
  article: Article | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by_user_id' })
  created_by_user: User | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'updated_by_user_id' })
  updated_by_user: User | null;
}
