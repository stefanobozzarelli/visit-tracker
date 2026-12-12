import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, OneToMany, JoinColumn } from 'typeorm';
import { User } from './User';
import { Client } from './Client';
import { Company } from './Company';
import { VisitReport } from './VisitReport';
import { Visit } from './Visit';
import { TodoAttachment } from './TodoAttachment';
import { TodoUpdate } from './TodoUpdate';
import { Claim } from './Claim';
import { CompanyVisit } from './CompanyVisit';
import { EmailTaskDraft } from './EmailTaskDraft';

@Entity('todo_items')
export class TodoItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'enum', enum: ['todo', 'in_progress', 'done'], default: 'todo' })
  status: 'todo' | 'in_progress' | 'done';

  @Column({ type: 'date', nullable: true })
  due_date: Date | null;

  @Column({ type: 'integer', default: 1, nullable: false })
  priority: number; // 1 = low, 2 = medium, 3 = high

  @Column()
  assigned_to_user_id: string;

  @Column()
  created_by_user_id: string;

  @Column({ nullable: true })
  client_id: string | null;

  @Column({ nullable: true })
  company_id: string | null;

  @Column({ nullable: true })
  visit_report_id: string | null;

  @Column({ nullable: true })
  visit_id: string | null;

  @Column({ nullable: true })
  claim_id: string | null;

  @Column({ nullable: true })
  company_visit_id: string | null;

  @Column({ nullable: true })
  opportunity_id: string | null;

  @Column({ default: 'work' })
  category: string; // 'work' | 'personal' | 'architectural_lines'

  // Todoist non è più usato (dic 2026): colonne tenute solo per non perdere i dati esistenti.
  // Todoist sync: id del task su Todoist e utente VT nel cui Todoist si trova
  @Column({ type: 'text', nullable: true })
  todoist_task_id: string | null;

  @Column({ type: 'text', nullable: true })
  todoist_owner_user_id: string | null;

  // Valorizzato quando il task è stato cancellato su Todoist: in VT resta in attesa
  // che l'utente scelga "ripristina" (lo ricrea su Todoist) o "elimina definitivamente".
  @Column({ type: 'timestamp', nullable: true })
  todoist_deleted_at: Date | null;

  /** The email this task was created from (forwarded to TradeFlow or from the Outlook button). */
  @Column({ type: 'uuid', nullable: true })
  source_email_id: string | null;

  /** When the task was closed and by whom (cleared when it is reopened). */
  @Column({ type: 'timestamp', nullable: true })
  completed_at: Date | null;

  @Column({ type: 'uuid', nullable: true })
  completed_by_user_id: string | null;

  // ---- Reminder ("allarme") and Google Calendar event (services/GoogleCalendar.ts) ----
  @Column({ type: 'timestamp', nullable: true })
  reminder_at: Date | null;

  // When the reminder email went out (null = still to send)
  @Column({ type: 'timestamp', nullable: true })
  reminder_sent_at: Date | null;

  // Google calendar chosen for the due date, the user whose Google account holds it, and the event id
  @Column({ type: 'varchar', nullable: true })
  calendar_id: string | null;

  @Column({ type: 'uuid', nullable: true })
  calendar_user_id: string | null;

  @Column({ type: 'varchar', nullable: true })
  calendar_event_id: string | null;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;

  // Relations
  @ManyToOne(() => EmailTaskDraft, { nullable: true, createForeignKeyConstraints: false })
  @JoinColumn({ name: 'source_email_id' })
  source_email: EmailTaskDraft | null;

  @ManyToOne(() => User, { nullable: true, createForeignKeyConstraints: false })
  @JoinColumn({ name: 'completed_by_user_id' })
  completed_by_user: User | null;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'assigned_to_user_id' })
  assigned_to_user: User;

  @ManyToOne(() => User)
  @JoinColumn({ name: 'created_by_user_id' })
  created_by_user: User;

  @ManyToOne(() => Client, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'client_id' })
  client: Client;

  @ManyToOne(() => Company)
  @JoinColumn({ name: 'company_id' })
  company: Company;

  @ManyToOne(() => VisitReport, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'visit_report_id' })
  visit_report: VisitReport | null;

  @ManyToOne(() => Visit, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'visit_id' })
  visit: Visit | null;

  @ManyToOne(() => Claim, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'claim_id' })
  claim: Claim | null;

  @ManyToOne(() => CompanyVisit, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'company_visit_id' })
  company_visit: CompanyVisit | null;

  @OneToMany(() => TodoAttachment, attachment => attachment.todo, { cascade: true })
  attachments: TodoAttachment[];

  @OneToMany(() => TodoUpdate, update => update.todo)
  updates: TodoUpdate[];
}
