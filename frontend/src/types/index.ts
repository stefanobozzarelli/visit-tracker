export interface User {
  id: string;
  email: string;
  name: string;
  role: 'master_admin' | 'admin' | 'manager' | 'sales_rep';
  can_view_revenue?: boolean;
  leave_enabled?: boolean;
  leave_admin?: boolean;
  leave_only?: boolean;
  language?: string;
}

export interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, name: string, password: string) => Promise<void>;
  logout: () => void;
  isLoading: boolean;
  error: string | null;
  isInitializing: boolean;
  authMode: 'online' | 'offline';
}

export interface Client {
  id: string;
  name: string;
  country: string;
  city?: string;
  notes?: string;
  created_at: string;
  updated_at: string;
  contacts?: ClientContact[];
  clientCompanies?: ClientCompany[];
  has_showroom?: boolean;
  showroom_count?: number;
}

export interface ClientContact {
  id: string;
  name: string;
  role?: string;
  email?: string;
  phone?: string;
  wechat?: string;
  notes?: string;
  business_card_filename?: string;
  business_card_s3_key?: string;
  business_card_file_size?: number;
  business_card_back_filename?: string;
  business_card_back_s3_key?: string;
  business_card_back_file_size?: number;
  client_id: string;
}

export interface Company {
  id: string;
  name: string;
  country: string;
  industry?: string;
  rapporto?: string;
  group_members?: string[] | null;
  price_list_sources?: string[] | null;
  created_at: string;
}

export interface ClientCompany {
  id: string;
  client_id: string;
  company_id: string;
  created_at: string;
  company?: Company;
}

export interface UserArea {
  companies: Company[];
  countries: string[];
}

export interface AdminOverride {
  id: string;
  user_id: string;
  client_id: string;
  override_type: 'grant' | 'deny';
  assigned_by_user_id: string;
  created_at: string;
  client?: Client;
}

export interface VisitDirectAttachment {
  id: string;
  visit_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  created_at: string;
  uploaded_by_user?: User;
}

export type ShowroomStatus = 'open' | 'closed' | 'opening' | 'none';
export type ShowroomType = 'shop_in_shop' | 'dedicated';

export interface Showroom {
  id: string;
  name: string;
  client_id: string;
  company_id?: string;
  status: ShowroomStatus;
  type?: ShowroomType | null;
  sqm?: number;
  address?: string;
  city?: string;
  province?: string;
  area?: string;
  notes?: string;
  latitude?: number;
  longitude?: number;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  client?: Client;
  company?: Company;
  created_by_user?: User;
  albums?: ShowroomPhotoAlbum[];
}

export interface ShowroomPhotoAlbum {
  id: string;
  showroom_id: string;
  date: string;
  title?: string;
  description?: string;
  created_by_user_id: string;
  created_at: string;
  photos?: ShowroomPhoto[];
  created_by_user?: User;
}

export interface ShowroomPhoto {
  id: string;
  album_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  created_at: string;
  uploaded_by_user?: User;
}

export interface Visit {
  id: string;
  client_id: string;
  visited_by_user_id: string;
  visit_date: string;
  status?: 'scheduled' | 'completed' | 'cancelled';
  meeting_type?: string;
  preparation?: string | null;
  created_at: string;
  updated_at?: string;
  client?: Client;
  visited_by_user?: User;
  reports?: VisitReport[];
  direct_attachments?: VisitDirectAttachment[];
}

export interface VisitReport {
  id: string;
  visit_id: string;
  company_id: string;
  section: string;
  content: string;
  status: 'draft' | 'submitted' | 'approved';
  /** Timestamp ISO di consegna al cliente, o null se non ancora consegnato */
  delivered_at: string | null;
  created_at: string;
  updated_at: string;
  company?: Company;
  attachments?: VisitAttachment[];
}

export interface VisitAttachment {
  id: string;
  visit_report_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  created_at: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

// Claims
export interface ClaimMovementAttachment {
  id: string;
  movement_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  created_at: string;
}

export interface ClaimMovement {
  id: string;
  claim_id: string;
  date: string;
  action: string;
  created_by_user_id: string;
  created_at: string;
  created_by_user?: User;
  attachments?: ClaimMovementAttachment[];
}

export interface Claim {
  id: string;
  client_id: string;
  company_id: string;
  date: string;
  comments?: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  client?: Client;
  company?: Company;
  created_by_user?: User;
  movements?: ClaimMovement[];
}

export interface TodoAttachment {
  id: string;
  todo_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  created_at: string;
  uploaded_by_user?: User;
}

export interface CompanyVisit {
  id: string;
  company_id: string;
  date: string;
  subject: string;
  report?: string | null;
  preparation?: string | null;
  participants_user_ids?: string | null;
  participants_external?: string | null;
  status: 'scheduled' | 'completed' | 'cancelled';
  meeting_type?: string;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  company?: Company;
  created_by_user?: User;
  attachments?: CompanyVisitAttachment[];
}

export interface CompanyVisitAttachment {
  id: string;
  company_visit_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  attachment_type?: 'pre_visit' | 'post_visit';
  created_at: string;
  uploaded_by_user?: User;
}

export interface TodoItem {
  id: string;
  title: string;
  status: 'todo' | 'in_progress' | 'done';
  priority?: number; // 1 = low, 2 = medium, 3 = high
  due_date?: string;
  assigned_to_user_id: string;
  created_by_user_id: string;
  client_id: string;
  company_id: string;
  visit_report_id?: string;
  visit_id?: string;
  claim_id?: string;
  company_visit_id?: string;
  category?: string; // 'work' | 'personal' | 'architectural_lines'
  description?: string | null;
  todoist_deleted_at?: string | null; // cancellato su Todoist, in attesa di decisione
  source_email_id?: string | null; // email da cui è nata (inoltrata o pulsante Outlook)
  source_email?: { id: string; subject: string } | null;
  completed_at?: string | null; // quando è stata chiusa
  completed_by_user_id?: string | null;
  completed_by_user?: { id: string; name: string } | null;
  created_at: string;
  updated_at: string;
  // Relations
  assigned_to_user?: User;
  created_by_user?: User;
  client?: Client;
  company?: Company;
  attachments?: TodoAttachment[];
  updates?: TodoUpdate[];
}

/** "Sviluppo" of a task: a dated note on how it is going, with who wrote it */
export interface TodoUpdate {
  id: string;
  todo_id: string;
  date: string; // YYYY-MM-DD
  text: string;
  created_by_user_id: string;
  created_at: string;
  created_by_user?: { id: string; name: string };
}

export interface CustomerOrderItem {
  id: string;
  order_id: string;
  article_code: string;
  description: string;
  format?: string;
  unit_of_measure: string;
  quantity: number;
  unit_price: number;
  discount?: number;
  total_line: number;
  created_at: string;
}

export interface CustomerOrder {
  id: string;
  visit_id: string;
  supplier_id: string;
  supplier_name: string;
  client_id: string;
  client_name: string;
  order_date: string;
  payment_method?: string;
  notes?: string;
  status: 'draft' | 'confirmed' | 'completed';
  total_amount: number;
  created_at: string;
  updated_at: string;
  // Relations
  visit?: Visit;
  supplier?: User;
  client?: Client;
  items?: CustomerOrderItem[];
}

export interface CommissionRate {
  id: string;
  company_id: string;
  country?: string;
  client_id?: string;
  rate_percent: number;
  company?: Company;
  client?: Client;
}

export interface SubAgentItem {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  notes?: string;
  user_id?: string;
  user?: User;
  rates?: SubAgentCommissionRateItem[];
}

export interface SubAgentCommissionRateItem {
  id: string;
  sub_agent_id: string;
  company_id: string;
  country?: string;
  client_id?: string;
  rate_percent: number;
  calc_on: 'gross' | 'residual';
  priority: number;
  company?: Company;
  client?: Client;
}

export interface InvoiceCommissionItem {
  id: string;
  invoice_id: string;
  commission_rate_percent: number;
  gross_commission: number;
  net_commission: number;
  manual_override: boolean;
  manual_amount?: number;
  commission_status: 'aggiunta' | 'controllata' | 'fatturata' | 'pagata' | 'pagati_subagenti';
  notes?: string;
  invoice?: any;
  sub_agent_commissions?: InvoiceSubAgentCommissionItem[];
}

export interface InvoiceSubAgentCommissionItem {
  id: string;
  sub_agent_id: string;
  rate_percent: number;
  calc_on: string;
  amount: number;
  sub_agent?: SubAgentItem;
}

export interface Project {
  id: string;
  project_number: number;
  project_code?: string | null;
  company_registration_code?: string | null;
  supplier_id?: string;
  client_id?: string;
  country?: string;
  registration_date?: string;
  project_name?: string;
  status: 'ATTIVO' | 'COMPLETATO' | 'SOSPESO' | 'CANCELLATO';
  project_development?: string;
  project_registration?: string;
  project_address?: string;
  project_type?: string;
  detail_of_project_type?: string;
  designated_area?: string;
  architect_designer?: string;
  developer?: string;
  contractor?: string;
  item?: string;
  quantity?: string;
  provisional_items?: { item: string; quantity: string }[] | null;
  provisional_closed?: boolean;
  note?: string;
  estimated_order_date?: string;
  estimated_delivery_date?: string;
  estimated_arrival_date?: string;
  estimated_order_note?: string;
  estimated_delivery_note?: string;
  estimated_arrival_note?: string;
  estimated_order_year_only?: boolean;
  estimated_delivery_year_only?: boolean;
  estimated_arrival_year_only?: boolean;
  project_value?: number;
  total_value_shipped?: number;
  created_at: string;
  updated_at: string;
  supplier?: Company;
  client?: Client;
}

// ---- Opportunities ----
export type OpportunityStatus = 'open' | 'in_progress' | 'qualified' | 'negotiation' | 'closed_won' | 'closed_lost';

export interface OpportunityAdvanceAttachment {
  id: string;
  advance_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  created_at: string;
  uploaded_by_user?: User;
}

export interface OpportunityAdvance {
  id: string;
  opportunity_id: string;
  date: string;
  description: string;
  created_by_user_id: string;
  created_at: string;
  created_by_user?: User;
  attachments?: OpportunityAdvanceAttachment[];
}

export interface OpportunityAttachment {
  id: string;
  opportunity_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  created_at: string;
  uploaded_by_user?: User;
}

export interface Opportunity {
  id: string;
  client_id: string;
  company_id: string;
  visit_id?: string;
  report_id?: string;
  title: string;
  description?: string;
  status: OpportunityStatus;
  estimated_value?: number;
  currency?: string;
  expected_close_date?: string;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  client?: Client;
  company?: Company;
  visit?: Visit;
  report?: VisitReport;
  created_by_user?: User;
  advances?: OpportunityAdvance[];
  attachments?: OpportunityAttachment[];
}

// ---- Offers ----
export type OfferStatus = 'draft' | 'sent' | 'accepted' | 'rejected' | 'expired';

export interface OfferItem {
  id: string;
  offer_id: string;
  serie?: string;
  articolo?: string;
  finitura?: string;
  formato?: string;
  spessore_mm?: number;
  prezzo_unitario: number;
  unita_misura?: string;
  quantita: number;
  total_amount: number;
  data?: string;
  tipo_offerta: string; // retail | progetto | promozionale | da_verificare
  promozionale: boolean;
  numero_progetto?: string;
  progetto_nome?: string;
  fase_progetto?: string;
  sviluppo_progetto?: string;
  project_id?: string;
  consegna_prevista?: string;
  note?: string;
  created_at: string;
  project?: Project;
  attachments?: OfferItemAttachment[];
}

export interface OfferAttachment {
  id: string;
  offer_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  created_at: string;
  uploaded_by_user?: User;
}

export interface OfferItemAttachment {
  id: string;
  offer_item_id: string;
  filename: string;
  file_size: number;
  s3_key: string;
  uploaded_by_user_id: string;
  created_at: string;
  uploaded_by_user?: User;
}

export interface Offer {
  id: string;
  client_id?: string;
  company_id?: string;
  project_id?: string;
  visit_id?: string;
  company_visit_id?: string;
  title?: string | null;
  offer_date: string;
  valid_until?: string;
  status: OfferStatus;
  currency?: string;
  notes?: string;
  total_amount: number;
  show_total?: boolean | null; // null = automatic (only when some line has a quantity)
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  client?: Client;
  company?: Company;
  project?: Project;
  visit?: Visit;
  company_visit?: any;
  created_by_user?: User;
  items?: OfferItem[];
  attachments?: OfferAttachment[];
}
