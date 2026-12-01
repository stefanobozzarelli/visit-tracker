import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, OneToMany } from 'typeorm';
import { VisitReport } from './VisitReport';
import { UserPermission } from './UserPermission';
import { UserCompany } from './UserCompany';
import { ClientCompany } from './ClientCompany';

@Entity('companies')
export class Company {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column()
  country: string;

  @Column({ nullable: true })
  industry: string;

  @Column({ nullable: true })
  rapporto: string;

  // Other companies whose price lists are also used for this company's invoices
  // (e.g. a group that invoices the articles of its brands)
  @Column({ type: 'text', array: true, nullable: true })
  price_list_sources: string[] | null;

  // A group of companies (e.g. "Gruppo ABK"): selecting it in the statistics
  // shows the data of all its member companies together
  @Column({ type: 'text', array: true, nullable: true })
  group_members: string[] | null;

  // 3-letter prefix of the company's project codes (e.g. ABK, ABS), unique
  @Column({ type: 'varchar', length: 3, nullable: true, unique: true })
  project_code_prefix: string | null;

  @CreateDateColumn()
  created_at: Date;

  @OneToMany(() => VisitReport, report => report.company)
  reports: VisitReport[];

  @OneToMany(() => UserPermission, permission => permission.company)
  permissions: UserPermission[];

  @OneToMany(() => UserCompany, uc => uc.company)
  userCompanies: UserCompany[];

  @OneToMany(() => ClientCompany, cc => cc.company)
  clientCompanies: ClientCompany[];
}
