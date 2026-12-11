import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

/**
 * An email forwarded to attivita@<INBOUND_EMAIL_DOMAIN> (routes/email-inbound.ts), read by the AI.
 * The proposed Attività wait here until the user reviews them (/email-proposte/:id) and creates them.
 */
@Entity('email_task_drafts')
export class EmailTaskDraft {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  user_id: string;

  @Column({ type: 'text', default: '' })
  subject: string;

  @Column({ type: 'text', default: '' })
  from_address: string;

  @Column({ type: 'text', default: '' })
  sent_at: string;

  @Column({ type: 'text', default: '' })
  summary: string;

  /** Text of the email (capped), shown on the review page and added to each task's description. */
  @Column({ type: 'text', default: '' })
  body: string;

  /** Proposed tasks: [{ title, description, due_date, priority, client_id, company_id, assigned_to_user_id }] */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  tasks: any[];

  /** Attachments already stored in S3: [{ name, size, key }] */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  attachments: any[];

  /** forward (email forwarded to TradeFlow) | outlook (Outlook button) */
  @Column({ default: 'forward' })
  source: string;

  /** Link to open the email in Outlook on the web (Outlook button only) */
  @Column({ type: 'text', default: '' })
  web_link: string;

  /** Message-ID of the forwarded email as received (to find it again in Outlook) */
  @Column({ type: 'text', default: '' })
  message_id: string;

  /** pending | done | discarded */
  @Column({ default: 'pending' })
  status: string;

  /** Created tasks once confirmed: [{ id, title }] */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  created: any[];

  @CreateDateColumn()
  created_at: Date;
}
