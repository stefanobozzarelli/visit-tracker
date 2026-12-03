import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, ManyToMany, JoinColumn, JoinTable } from 'typeorm';
import { Company } from './Company';
import { Client } from './Client';

export enum ProjectStatus {
  ATTIVO = 'ATTIVO',
  COMPLETATO = 'COMPLETATO',
  SOSPESO = 'SOSPESO',
  CANCELLATO = 'CANCELLATO',
}

export enum ProjectDevelopment {
  INFO_DAL_CLIENTE = 'INFO DAL CLIENTE',
  RICHIESTA_OFFERTA = 'RICHIESTA OFFERTA',
  OFFERTA_FATTA = 'OFFERTA FATTA',
  ORDINE_CONFERMATO = 'ORDINE CONFERMATO',
  IN_PRODUZIONE = 'IN PRODUZIONE',
  SPEDITO_PARZIALMENTE = 'SPEDITO PARZIALMENTE',
  SPEDITO = 'SPEDITO',
  CONSEGNATO = 'CONSEGNATO',
}

export enum ProjectRegistration {
  INFO_DAL_CLIENTE = 'INFO DAL CLIENTE',
  RICHIESTA_REGISTRAZIONE = 'RICHIESTA REGISTRAZIONE',
  PROGETTO_REGISTRATO = 'PROGETTO REGISTRATO',
  REGISTRAZIONE_RIFIUTATA = 'REGISTRAZIONE RIFIUTATA',
}

export enum ProjectType {
  RESIDENTIAL = 'RESIDENTIAL',
  COMMERCIAL = 'COMMERCIAL',
}

@Entity('projects')
export class Project {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'int', nullable: true })
  project_number: number;

  // Company project code, e.g. ABS-26-300 (see ProjectCodeService).
  // Generated automatically; can be changed by hand (double confirmation in the UI).
  @Column({ type: 'varchar', length: 50, nullable: true, unique: true })
  project_code: string | null;

  // The project's registration code given by the company (optional, free text)
  @Column({ type: 'varchar', nullable: true })
  company_registration_code: string | null;

  // Supplier = Company (our companies/suppliers)
  @Column({ nullable: true })
  supplier_id: string;

  @ManyToOne(() => Company, { nullable: true, eager: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'supplier_id' })
  supplier: Company;

  // Client (our clients)
  @Column({ nullable: true })
  client_id: string;

  @ManyToOne(() => Client, { nullable: true, eager: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'client_id' })
  client: Client;

  // Developer client (linked client from anagrafica)
  @Column({ nullable: true })
  developer_client_id: string;

  @ManyToOne(() => Client, { nullable: true, eager: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'developer_client_id' })
  developer_client: Client;

  // Architect clients (many-to-many)
  @ManyToMany(() => Client, { eager: true })
  @JoinTable({
    name: 'project_architect_clients',
    joinColumn: { name: 'project_id', referencedColumnName: 'id' },
    inverseJoinColumn: { name: 'client_id', referencedColumnName: 'id' },
  })
  architect_clients: Client[];

  @Column({ nullable: true })
  country: string;

  @Column({ type: 'date', nullable: true })
  registration_date: Date;

  @Column({ nullable: true })
  project_name: string;

  @Column({
    type: 'enum',
    enum: ProjectStatus,
    default: ProjectStatus.ATTIVO,
  })
  status: ProjectStatus;

  @Column({ nullable: true })
  project_development: string;

  @Column({ nullable: true })
  project_registration: string;

  @Column({ type: 'text', nullable: true })
  project_address: string;

  @Column({ nullable: true })
  project_type: string;

  @Column({ nullable: true })
  detail_of_project_type: string;

  @Column({ nullable: true })
  designated_area: string;

  @Column({ nullable: true })
  architect_designer: string;

  @Column({ nullable: true })
  developer: string;

  @Column({ nullable: true })
  contractor: string;

  @Column({ nullable: true })
  item: string;

  @Column({ nullable: true })
  quantity: string;

  /** Provisional products (before the final offer): [{ item, quantity }]. item/quantity above mirror them. */
  @Column({ type: 'jsonb', nullable: true })
  provisional_items: { item: string; quantity: string }[] | null;

  /** True once the final offer holds the products: the provisional list is closed */
  @Column({ type: 'boolean', default: false })
  provisional_closed: boolean;

  @Column({ type: 'text', nullable: true })
  note: string;

  @Column({ type: 'date', nullable: true })
  estimated_order_date: Date;

  /** True when only the year is known (the date is then 1 January) */
  @Column({ type: 'boolean', default: false })
  estimated_order_year_only: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  estimated_order_note: string;

  @Column({ type: 'date', nullable: true })
  estimated_delivery_date: Date;

  /** True when only the year is known (the date is then 1 January) */
  @Column({ type: 'boolean', default: false })
  estimated_delivery_year_only: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  estimated_delivery_note: string;

  @Column({ type: 'date', nullable: true })
  estimated_arrival_date: Date;

  /** True when only the year is known (the date is then 1 January) */
  @Column({ type: 'boolean', default: false })
  estimated_arrival_year_only: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  estimated_arrival_note: string;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  project_value: number;

  // When false, project_value is auto-computed from the sum of linked offers.
  // When true, the user has manually overridden the value.
  @Column({ type: 'boolean', default: false })
  project_value_manual: boolean;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  total_value_shipped: number;

  // true when total_value_shipped is the sum of the invoice lines linked to the project
  @Column({ type: 'boolean', default: false })
  total_value_shipped_auto: boolean;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}
