import { DataSource } from 'typeorm';
import { User } from '../entities/User';
import { Company } from '../entities/Company';
import { Client } from '../entities/Client';
import { ClientContact } from '../entities/ClientContact';
import { Visit } from '../entities/Visit';
import { VisitReport } from '../entities/VisitReport';
import { VisitAttachment } from '../entities/VisitAttachment';
import { UserPermission } from '../entities/UserPermission';
import { TodoItem } from '../entities/TodoItem';
import { CustomerOrder } from '../entities/CustomerOrder';
import { CustomerOrderItem } from '../entities/CustomerOrderItem';
import { Invoice } from '../entities/Invoice';
import { InvoiceLineItem } from '../entities/InvoiceLineItem';
import { CommissionRate } from '../entities/CommissionRate';
import { CommissionSchedule } from '../entities/CommissionSchedule';
import { SubAgent } from '../entities/SubAgent';
import { SubAgentCommissionRate } from '../entities/SubAgentCommissionRate';
import { InvoiceCommission } from '../entities/InvoiceCommission';
import { InvoiceSubAgentCommission } from '../entities/InvoiceSubAgentCommission';
import { SubAgentExpense } from '../entities/SubAgentExpense';
import { Project } from '../entities/Project';
import { TodoAttachment } from '../entities/TodoAttachment';
import { TodoUpdate } from '../entities/TodoUpdate';
import { EmailTaskDraft } from '../entities/EmailTaskDraft';
import { Claim } from '../entities/Claim';
import { ClaimMovement } from '../entities/ClaimMovement';
import { ClaimMovementAttachment } from '../entities/ClaimMovementAttachment';
import { CompanyVisit } from '../entities/CompanyVisit';
import { CompanyVisitAttachment } from '../entities/CompanyVisitAttachment';
import { VisitDirectAttachment } from '../entities/VisitDirectAttachment';
import { UserCompany } from '../entities/UserCompany';
import { UserCountry } from '../entities/UserCountry';
import { ClientCompany } from '../entities/ClientCompany';
import { Showroom } from '../entities/Showroom';
import { ShowroomPhotoAlbum } from '../entities/ShowroomPhotoAlbum';
import { ShowroomPhoto } from '../entities/ShowroomPhoto';
import { Offer } from '../entities/Offer';
import { OfferItem } from '../entities/OfferItem';
import { OfferAttachment } from '../entities/OfferAttachment';
import { OfferItemAttachment } from '../entities/OfferItemAttachment';
import { UserLoginLog } from '../entities/UserLoginLog';
import { Opportunity } from '../entities/Opportunity';
import { OpportunityAdvance } from '../entities/OpportunityAdvance';
import { OpportunityAttachment } from '../entities/OpportunityAttachment';
import { OpportunityAdvanceAttachment } from '../entities/OpportunityAdvanceAttachment';
import { Trip } from '../entities/Trip';
import { ProjectAttachment } from '../entities/ProjectAttachment';
import { ProjectMovement } from '../entities/ProjectMovement';
import { ProjectMovementAttachment } from '../entities/ProjectMovementAttachment';
import { ClientRelationship } from '../entities/ClientRelationship';
import { TodoistAdminTask } from '../entities/TodoistAdminTask';
import { PriceList } from '../entities/PriceList';
import { Article } from '../entities/Article';
import { ArticlePrice } from '../entities/ArticlePrice';
import { ArticleAlias } from '../entities/ArticleAlias';
import { LeaveEntry } from '../entities/LeaveEntry';
import { CompanyClosure } from '../entities/CompanyClosure';
import { CustomHoliday } from '../entities/CustomHoliday';
import { CustomerPriceItem } from '../entities/CustomerPriceItem';
import { CustomerPriceNote } from '../entities/CustomerPriceNote';
import { CustomerPriceImport } from '../entities/CustomerPriceImport';
import { Sample } from '../entities/Sample';
import { TripAttachment } from '../entities/TripAttachment';
import { ChangeLog } from '../entities/ChangeLog';
import { ClientCompanyTerms } from '../entities/ClientCompanyTerms';
import { ExclusiveSeries } from '../entities/ExclusiveSeries';
import { GeneralCondition } from '../entities/GeneralCondition';
import { OfferVersion } from '../entities/OfferVersion';
import { CustomerListPrice } from '../entities/CustomerListPrice';

require('dotenv').config();

const isDevelopment = process.env.NODE_ENV !== 'production';

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  username: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || 'password',
  database: process.env.DB_DATABASE || 'visit_tracker',
  synchronize: true,
  logging: isDevelopment,
  entities: [User, Company, Client, ClientContact, Visit, VisitReport, VisitAttachment, UserPermission, TodoItem, TodoAttachment, TodoUpdate, EmailTaskDraft, CustomerOrder, CustomerOrderItem, Invoice, InvoiceLineItem, CommissionRate, CommissionSchedule, SubAgent, SubAgentCommissionRate, InvoiceCommission, InvoiceSubAgentCommission, SubAgentExpense, Project, Claim, ClaimMovement, ClaimMovementAttachment, CompanyVisit, CompanyVisitAttachment, VisitDirectAttachment, UserCompany, UserCountry, ClientCompany, Showroom, ShowroomPhotoAlbum, ShowroomPhoto, Offer, OfferItem, OfferAttachment, OfferItemAttachment, UserLoginLog, Opportunity, OpportunityAdvance, OpportunityAttachment, OpportunityAdvanceAttachment, Trip, ProjectAttachment, ProjectMovement, ProjectMovementAttachment, ClientRelationship, TodoistAdminTask, PriceList, Article, ArticlePrice, ArticleAlias, LeaveEntry, CompanyClosure, CustomHoliday, CustomerPriceItem, CustomerPriceNote, CustomerPriceImport, Sample, TripAttachment, ChangeLog, ClientCompanyTerms, ExclusiveSeries, GeneralCondition, OfferVersion, CustomerListPrice],
  migrations: ['src/migrations/**/*.ts'],
  subscribers: ['src/subscribers/**/*.ts'],
});
