import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

/**
 * One saved change: who did it, when, on which record and which fields.
 * Written for every successful create, update or delete made through the API
 * (see middleware/changeLog.ts), so each record keeps its author and date.
 */
@Entity('change_logs')
@Index(['entity_type', 'entity_id'])
@Index(['client_id'])
export class ChangeLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  user_id: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  user_name: string | null;

  /** POST, PUT, PATCH or DELETE */
  @Column({ type: 'varchar', length: 10 })
  method: string;

  /** First part of the API path: clients, visits, projects, offers, trips… */
  @Column({ type: 'varchar', length: 40 })
  entity_type: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  entity_id: string | null;

  /** The rest of the path with ids removed, e.g. "reports" or "attachments" */
  @Column({ type: 'varchar', length: 200, nullable: true })
  sub_path: string | null;

  /** The client the record belongs to, so the client card can show its history */
  @Column({ type: 'varchar', length: 64, nullable: true })
  client_id: string | null;

  /** Names of the fields sent (never their values) */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  fields: string[];

  @CreateDateColumn()
  created_at: Date;
}
