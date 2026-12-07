import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Company, CompanyVisit, Visit, TodoItem, Claim, Opportunity } from '../types';
import { METADATA_SECTION } from '../utils/visitMetadata';
import { fmtEur, fmtNum } from '../utils/numberFormat';
import '../styles/ProjectDetail.css';
import '../styles/ClientDetail.css';
import '../styles/CompanyDetail.css';
import { COMPANY_SECTIONS } from './CompanySection';
import { tr } from '../i18n';

const formatDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString('it-IT') : '-');
const MONTHS = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];

const MEETING_STATUS: Record<string, string> = { scheduled: 'Programmato', completed: 'Completato', cancelled: 'Annullato' };
const CLAIM_STATUS: Record<string, string> = { open: 'Aperto', in_progress: 'In corso', resolved: 'Risolto', closed: 'Chiuso' };
const OPP_STATUS: Record<string, string> = {
  open: 'Aperta', in_progress: 'In corso', qualified: 'Qualificata', negotiation: 'Trattativa',
  closed_won: 'Vinta', closed_lost: 'Persa',
};

// Pantone 2027 accents (same as ProjectDetail)
const P = '#6F303A';      // Tibetan Red
const SPICE = '#AF6047';  // Spice Route
const SUDAN = '#A46F37';  // Sudan Brown
const TIGER = '#937D64';  // Tiger's Eye
const PALM = '#B0AF6A';   // Palm
const AQUA = '#94CCCF';   // Aqua Splash

const Card: React.FC<{ title: string; accent?: string; icon?: string; wide?: boolean; children: React.ReactNode }> = ({ title, accent, icon, wide, children }) => (
  <section className={`pd-card${wide ? ' pd-card-wide' : ''}`} style={accent ? ({ '--pd-accent': accent } as React.CSSProperties) : undefined}>
    <h3 className="pd-card-title">{icon && <span className="pd-card-icon" aria-hidden>{icon}</span>}{title}</h3>
    {children}
  </section>
);

const isOpenTodo = (t: TodoItem) => t.status !== 'done' && (t.status as string) !== 'completed';
const listOf = (r: any) => (r?.success && Array.isArray(r.data) ? r.data : []);
const uniqById = <T extends { id: string }>(items: T[]) => [...new Map(items.map(i => [i.id, i])).values()];

export const CompanyDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const canViewRevenue = user?.role === 'master_admin' || (user?.role === 'admin' && !!(user as any)?.can_view_revenue);

  const [company, setCompany] = useState<Company | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [meetings, setMeetings] = useState<CompanyVisit[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [priceLists, setPriceLists] = useState<any[]>([]);
  const [stats, setStats] = useState<any>(null);
  const [commAll, setCommAll] = useState<any>(null);
  const [commYear, setCommYear] = useState<any>(null);
  const [showAllClients, setShowAllClients] = useState(false);
  const [showAllVisits, setShowAllVisits] = useState(false);
  const [loading, setLoading] = useState(true);

  const year = new Date().getFullYear();

  useEffect(() => { loadData(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  const loadData = async () => {
    if (!id) return;
    setLoading(true);
    setShowAllClients(false);
    try {
      let comp: Company | null = null;
      let all: Company[] = [];
      try { const r = await apiService.getCompany(id); if (r.success && r.data) comp = r.data; } catch {}
      try { const r = await apiService.getCompanies(); all = listOf(r); } catch {}
      setCompany(comp);
      setCompanies(all);
      if (!comp) return;

      // A statistics group ("Gruppo ABK") shows the data of all its member companies together
      const ids = [...new Set([id, ...(comp.group_members || [])])];
      const each = <T,>(fn: (cid: string) => Promise<any>) =>
        Promise.all(ids.map(cid => fn(cid).then(listOf).catch(() => []))).then(r => r.flat() as T[]);

      const tasks: Promise<any>[] = [
        apiService.getCompanyVisits({ companyIds: ids }).then(r => setMeetings(listOf(r))).catch(() => {}),
        apiService.getVisits().then(r => setVisits(listOf(r))).catch(() => {}),
        apiService.getClients().then(r => setClients(listOf(r))).catch(() => {}),
        each<TodoItem>(cid => apiService.getTodos({ companyId: cid })).then(r => setTodos(uniqById(r))),
        each<Claim>(cid => apiService.getClaims({ company_id: cid })).then(r => setClaims(uniqById(r))),
        each<Opportunity>(cid => apiService.getOpportunities({ company_id: cid })).then(r => setOpportunities(uniqById(r))),
      ];
      if (canViewRevenue) {
        // The backend expands a group id into the group + its members for these statistics
        tasks.push(
          apiService.getInvoiceStats({ company_id: id }).then(r => setStats(r?.success ? r.data : null)).catch(() => setStats(null)),
          apiService.getCommissionStats({ company_id: id }).then(r => setCommAll(r?.success ? r.data : null)).catch(() => setCommAll(null)),
          apiService.getCommissionStats({ company_id: id, start_date: `${year}-01-01`, end_date: `${year}-12-31` })
            .then(r => setCommYear(r?.success ? r.data : null)).catch(() => setCommYear(null)),
          each<any>(cid => apiService.getPriceLists(cid)).then(r => setPriceLists(uniqById(r).filter(p => ids.includes(p.company_id)))),
        );
      } else {
        setStats(null); setCommAll(null); setCommYear(null); setPriceLists([]);
      }
      await Promise.all(tasks);
    } finally {
      setLoading(false);
    }
  };

  const byId = useMemo(() => new Map(companies.map(c => [c.id, c])), [companies]);
  const memberIds = useMemo(() => (company?.group_members || []).filter(m => m !== id), [company, id]);
  const isGroup = memberIds.length > 0;
  const groupIds = useMemo(() => new Set([id!, ...memberIds]), [id, memberIds]);
  const parentGroups = useMemo(
    () => companies.filter(c => c.id !== id && (c.group_members || []).includes(id!)),
    [companies, id],
  );
  const members = useMemo(
    () => memberIds.map(m => byId.get(m)).filter(Boolean).sort((a, b) => a!.name.localeCompare(b!.name)) as Company[],
    [memberIds, byId],
  );
  const companyName = (cid?: string) => (cid && byId.get(cid)?.name) || '';

  // Client visits that have a report for this supplier (or a company of the group)
  const supplierVisits = useMemo(() => visits
    .map(v => ({ v, reps: (v.reports || []).filter(r => r.section !== METADATA_SECTION && r.company_id && groupIds.has(r.company_id)) }))
    .filter(x => x.reps.length > 0)
    .sort((a, b) => new Date(b.v.visit_date).getTime() - new Date(a.v.visit_date).getTime()),
  [visits, groupIds]);

  const sortedMeetings = useMemo(
    () => [...meetings].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [meetings],
  );
  const lastMeeting = sortedMeetings.find(m => m.status !== 'cancelled' && new Date(m.date) <= new Date());
  const nextMeeting = [...sortedMeetings].reverse().find(m => m.status === 'scheduled' && new Date(m.date) > new Date());

  const openTodos = useMemo(() => todos.filter(isOpenTodo)
    .sort((a, b) => (a.due_date ? new Date(a.due_date).getTime() : Infinity) - (b.due_date ? new Date(b.due_date).getTime() : Infinity)),
  [todos]);
  const openClaims = useMemo(() => claims.filter(c => c.status === 'open' || c.status === 'in_progress'), [claims]);
  const activeOpps = useMemo(() => opportunities.filter(o => o.status !== 'closed_won' && o.status !== 'closed_lost'), [opportunities]);
  const pipelineValue = activeOpps.reduce((s, o) => s + (Number(o.estimated_value) || 0), 0);

  // Clients followed for this supplier: assigned in the client record, plus those that bought from it
  const followedClients = useMemo(() => {
    const revenue = new Map<string, number>();
    for (const r of stats?.revenue_by_client || []) revenue.set(r.client_id, Number(r.total) || 0);
    const lastVisit = new Map<string, string>();
    for (const { v } of supplierVisits) if (!lastVisit.has(v.client_id)) lastVisit.set(v.client_id, v.visit_date);
    const rows = new Map<string, { id: string; name: string; country?: string; city?: string; revenue: number; lastVisit?: string }>();
    for (const c of clients) {
      const linked = (c.clientCompanies || []).some((cc: any) => groupIds.has(cc.company_id));
      if (linked || revenue.has(c.id)) {
        rows.set(c.id, { id: c.id, name: c.name, country: c.country, city: c.city, revenue: revenue.get(c.id) || 0, lastVisit: lastVisit.get(c.id) });
      }
    }
    for (const r of stats?.revenue_by_client || []) {
      if (!rows.has(r.client_id) && r.client_id) rows.set(r.client_id, { id: r.client_id, name: r.client_name || '-', revenue: Number(r.total) || 0 });
    }
    return [...rows.values()].sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
  }, [clients, groupIds, stats, supplierVisits]);

  // Revenue per month (last 12 months) and per year
  const months = useMemo(() => {
    const totals = new Map<string, number>();
    for (const r of stats?.revenue_by_month || []) totals.set(r.month, Number(r.total) || 0);
    const out: { key: string; label: string; total: number }[] = [];
    const d = new Date();
    d.setDate(1);
    for (let i = 11; i >= 0; i--) {
      const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
      const key = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
      out.push({ key, label: `${tr(MONTHS[m.getMonth()])}${m.getMonth() === 0 ? ` ${String(m.getFullYear()).slice(2)}` : ''}`, total: totals.get(key) || 0 });
    }
    return out;
  }, [stats]);
  const maxMonth = Math.max(1, ...months.map(m => m.total));
  const yearTotal = (y: number) => (stats?.revenue_by_month || [])
    .filter((r: any) => String(r.month).startsWith(`${y}-`)).reduce((s: number, r: any) => s + (Number(r.total) || 0), 0);
  const thisYear = yearTotal(year);
  const lastYear = yearTotal(year - 1);
  // Year to date compared with the same months of last year
  const monthNow = new Date().getMonth() + 1;
  const lastYearSamePeriod = (stats?.revenue_by_month || [])
    .filter((r: any) => String(r.month).startsWith(`${year - 1}-`) && Number(String(r.month).slice(5, 7)) <= monthNow)
    .reduce((s: number, r: any) => s + (Number(r.total) || 0), 0);
  const trend = lastYearSamePeriod > 0 ? ((thisYear - lastYearSamePeriod) / lastYearSamePeriod) * 100 : null;

  if (loading) return <div className="pd-page"><div className="cd-loading">{tr('Caricamento...')}</div></div>;
  if (!company) return <div className="pd-page"><div className="cd-loading">{tr('Fornitore non trovato')}</div></div>;

  const back = `/companies/${id}`;
  const hasRevenue = canViewRevenue && stats && (stats.invoice_count > 0 || (commAll?.count || 0) > 0);
  const byCompany: any[] = (stats?.revenue_by_company || []).filter((r: any) => Number(r.total) > 0);
  const commByCompany = new Map<string, any>((commAll?.by_company || []).map((r: any) => [r.company_id, r]));
  const accent = (c: string) => ({ '--pd-accent': c } as React.CSSProperties);

  return (
    <div className="pd-page">
      <button className="pd-back" onClick={() => navigate('/companies')}>← {tr('Torna ai fornitori')}</button>

      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{isGroup ? tr('Gruppo') : tr('Fornitore')}</span>
            {company.rapporto && <span className="pd-chip pd-chip-soft">{company.rapporto}</span>}
            {parentGroups.map(g => (
              <button key={g.id} className="pd-chip" onClick={() => navigate(`/companies/${g.id}`)}>{tr('Fa parte di {name}', { name: g.name })} ›</button>
            ))}
          </div>
          <h1 className="pd-title">{company.name}</h1>
          <p className="pd-subtitle">{[company.country, company.industry].filter(Boolean).join(' · ') || '—'}</p>
        </div>
      </header>

      {isGroup && (
        <div className="pd-grid">
          <Card title={tr('Aziende del gruppo · i dati qui sotto sono la somma di tutte')} accent={TIGER} icon="◆" wide>
            <div className="cdx-chips">
              {members.map(m => (
                <button key={m.id} className="cdx-company" onClick={() => navigate(`/companies/${m.id}`)}>{m.name} ›</button>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Key figures */}
      <div className={`pd-kpis${canViewRevenue ? ' cpd-kpis-6' : ''}`}>
        {canViewRevenue && (
          <div className="pd-kpi" style={accent(P)}>
            <span>{tr('Fatturato {year}', { year })}</span>
            <strong>{fmtEur(thisYear, { maximumFractionDigits: 0 })}</strong>
            {trend !== null && (
              <small className={trend >= 0 ? 'up' : 'down'}>
                {trend >= 0 ? '▲' : '▼'} {fmtNum(Math.abs(trend), { maximumFractionDigits: 0 })}% {tr('sullo stesso periodo {year}', { year: year - 1 })}
              </small>
            )}
          </div>
        )}
        {canViewRevenue && (
          <div className="pd-kpi" style={accent(PALM)}>
            <span>{tr('Provvigioni {year}', { year })}</span>
            <strong>{fmtEur(commYear?.total_gross || 0, { maximumFractionDigits: 0 })}</strong>
            {(commYear?.total_net || 0) !== (commYear?.total_gross || 0) && (
              <small>{tr('netto')} {fmtEur(commYear?.total_net || 0, { maximumFractionDigits: 0 })}</small>
            )}
          </div>
        )}
        <div className="pd-kpi" style={accent(SPICE)}>
          <span>{tr('Clienti seguiti')}</span>
          <strong>{fmtNum(followedClients.length)}</strong>
        </div>
        <div className="pd-kpi" style={accent(SUDAN)}>
          <span>{tr('Ultimo incontro')}</span>
          <strong>{lastMeeting ? formatDate(lastMeeting.date) : tr('Mai')}</strong>
          {nextMeeting && <small>{tr('prossimo {date}', { date: formatDate(nextMeeting.date) })}</small>}
        </div>
        <div className="pd-kpi" style={accent(AQUA)}>
          <span>{tr('Ultima visita cliente')}</span>
          <strong>{supplierVisits[0] ? formatDate(supplierVisits[0].v.visit_date) : tr('Mai')}</strong>
        </div>
        <div className="pd-kpi" style={accent(TIGER)}>
          <span>{tr('Attività aperte')}</span>
          <strong className={openTodos.length > 0 ? 'cdx-alert' : undefined}>{openTodos.length}</strong>
        </div>
      </div>

      {/* Supplier card: one row per section */}
      <section className="pd-panel" style={accent(P)}>
        <div className="pd-panel-head"><h2>{tr('Scheda fornitore')}</h2></div>
        <div className="cdx-hub">
          {COMPANY_SECTIONS.filter(s => !s.revenue || canViewRevenue).map(s => (
            <button key={s.key} className="pd-row" onClick={() => navigate(`/companies/${id}/${s.key}`)}>
              <div><strong>{tr(s.title)}</strong><small>{tr(s.sub)}</small></div>
              <span className="pd-row-go">›</span>
            </button>
          ))}
        </div>
      </section>

      {/* Revenue */}
      {canViewRevenue && (
        <section className="pd-panel" style={accent(PALM)}>
          <div className="pd-panel-head">
            <h2>{tr('Fatturato e provvigioni')}</h2>
            <div className="cdx-actions">
              <button className="pd-btn pd-btn-sm" onClick={() => navigate('/amministrazione/fatturato')}>{tr('Fatturato')}</button>
              <button className="pd-btn pd-btn-sm" onClick={() => navigate('/amministrazione/provvigioni')}>{tr('Provvigioni')}</button>
            </div>
          </div>
          {!hasRevenue ? (
            <p className="pd-empty">{tr('Nessuna fattura caricata per questo fornitore')}</p>
          ) : (
            <>
              <div className="sd-kpis">
                <div><span>{tr('Fatturato totale')}</span><strong>{fmtEur(stats.grand_total, { maximumFractionDigits: 0 })}</strong></div>
                <div><span>{tr('Fatturato {year}', { year: year - 1 })}</span><strong>{fmtEur(lastYear, { maximumFractionDigits: 0 })}</strong></div>
                <div><span>{tr('Fatture')}</span><strong>{fmtNum(stats.invoice_count)}</strong></div>
                <div><span>{tr('Provvigioni totali')}</span><strong>{fmtEur(commAll?.total_gross || 0, { maximumFractionDigits: 0 })}</strong></div>
              </div>
              <div className="sd-chart-label">{tr('Ultimi 12 mesi')}</div>
              <div className="sd-bars">
                {months.map(m => (
                  <div key={m.key} className="sd-bar-col" title={`${m.label}: ${fmtEur(m.total)}`}>
                    <div className="sd-bar-track"><div className="sd-bar" style={{ height: `${(m.total / maxMonth) * 100}%` }} /></div>
                    <div className="sd-bar-label">{m.label}</div>
                  </div>
                ))}
              </div>
              {isGroup && byCompany.length > 0 && (
                <>
                  <div className="sd-chart-label">{tr('Per azienda del gruppo')}</div>
                  <div className="pd-list">
                    {byCompany.map((r: any) => (
                      <button key={r.company_id} className="pd-row" onClick={() => navigate(`/companies/${r.company_id}`)}>
                        <div>
                          <strong>{r.company_name || companyName(r.company_id)}</strong>
                          <small>
                            {tr('{n} fatture', { n: fmtNum(r.count) })}
                            {commByCompany.get(r.company_id) && ` · ${tr('provvigioni {amount}', { amount: fmtEur(commByCompany.get(r.company_id).total_gross, { maximumFractionDigits: 0 }) })}`}
                          </small>
                        </div>
                        <span className="pd-row-amount">{fmtEur(r.total, { maximumFractionDigits: 0 })}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </section>
      )}

      {/* Clients */}
      <section className="pd-panel" style={accent(SPICE)}>
        <div className="pd-panel-head">
          <h2>{tr('Clienti seguiti')}<span className="cdx-count">({followedClients.length})</span></h2>
          {followedClients.length > 8 && (
            <button className="pd-btn pd-btn-sm" onClick={() => setShowAllClients(s => !s)}>{showAllClients ? tr('Mostra meno') : tr('Mostra tutti')}</button>
          )}
        </div>
        {followedClients.length === 0 ? (
          <p className="pd-empty">{tr('Nessun cliente collegato a questo fornitore')}</p>
        ) : (
          <div className="pd-list">
            {(showAllClients ? followedClients : followedClients.slice(0, 8)).map(c => (
              <button key={c.id} className="pd-row" onClick={() => navigate(`/clients/${c.id}`)}>
                <div>
                  <strong>{c.name}</strong>
                  <small>
                    {[c.city, c.country].filter(Boolean).join(', ') || '-'}
                    {c.lastVisit && ` · ${tr('ultima visita {date}', { date: formatDate(c.lastVisit) })}`}
                  </small>
                </div>
                <span className="pd-row-amount">
                  {canViewRevenue && c.revenue > 0 && fmtEur(c.revenue, { maximumFractionDigits: 0 })}
                  <span className="pd-row-go">→</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="cdx-panels">
        {/* Supplier meetings */}
        <section className="pd-panel" style={accent(SUDAN)}>
          <div className="pd-panel-head">
            <h2>{tr('Incontri con il fornitore')}<span className="cdx-count">({meetings.length})</span></h2>
            <div className="cdx-actions">
              <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/company-visits/new?companyId=${id}&returnTo=${back}`)}>{tr('+ Crea')}</button>
              <button className="pd-btn pd-btn-sm" onClick={() => navigate('/company-visits')}>{tr('Vedi tutti')}</button>
            </div>
          </div>
          {sortedMeetings.length === 0 ? (
            <p className="pd-empty">{tr('Nessun incontro registrato')}</p>
          ) : (
            <div className="pd-list">
              {sortedMeetings.slice(0, 5).map(m => (
                <button key={m.id} className="pd-row" onClick={() => navigate(`/company-visits/${m.id}`)}>
                  <div>
                    <strong>{formatDate(m.date)} · {m.subject || tr('Incontro')}</strong>
                    <small>
                      {isGroup && m.company_id !== id && `${companyName(m.company_id)} · `}
                      {m.created_by_user?.name || ''}
                    </small>
                  </div>
                  <span className={`pd-status ${m.report ? 'ok' : m.status === 'cancelled' ? 'stop' : 'pause'}`}>
                    <i />{m.report ? tr('Report') : MEETING_STATUS[m.status] ? tr(MEETING_STATUS[m.status]) : m.status}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Client visits with a report for this supplier */}
        <section className="pd-panel" style={accent(AQUA)}>
          <div className="pd-panel-head">
            <h2>{tr('Visite ai clienti')}<span className="cdx-count">({supplierVisits.length})</span></h2>
            {supplierVisits.length > 6 && (
              <button className="pd-btn pd-btn-sm" onClick={() => setShowAllVisits(s => !s)}>
                {showAllVisits ? tr('Mostra meno') : tr('Mostra tutte ({n})', { n: supplierVisits.length })}
              </button>
            )}
          </div>
          {supplierVisits.length === 0 ? (
            <p className="pd-empty">{tr('Nessuna visita con report per questo fornitore')}</p>
          ) : (
            <div className="pd-list">
              {(showAllVisits ? supplierVisits : supplierVisits.slice(0, 6)).map(({ v, reps }) => (
                <button key={v.id} className="pd-row" onClick={() => navigate(`/visits/${v.id}?highlight=${v.id}`)}>
                  <div>
                    <strong>{formatDate(v.visit_date)} · {v.client?.name || '-'}</strong>
                    <small>
                      {v.visited_by_user?.name ? tr('di {name}', { name: v.visited_by_user.name }) : ''}
                      {isGroup && ` · ${[...new Set(reps.map(r => companyName(r.company_id)))].filter(Boolean).join(', ')}`}
                    </small>
                  </div>
                  <span className="pd-status ok"><i />{tr('{n} report', { n: reps.length })}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Tasks */}
        <section className="pd-panel" style={accent(TIGER)}>
          <div className="pd-panel-head">
            <h2>{tr('Attività aperte')}<span className="cdx-count">({openTodos.length})</span></h2>
            <div className="cdx-actions">
              <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/todos/new?companyId=${id}&returnTo=${back}`)}>{tr('+ Crea')}</button>
              <button className="pd-btn pd-btn-sm" onClick={() => navigate('/tasks')}>{tr('Vedi tutti')}</button>
            </div>
          </div>
          {openTodos.length === 0 ? (
            <p className="pd-empty">{tr('Nessuna attività aperta')}</p>
          ) : (
            <div className="pd-list">
              {openTodos.slice(0, 6).map(t => {
                const overdue = t.due_date && new Date(t.due_date) < new Date();
                return (
                  <button key={t.id} className="pd-row" onClick={() => navigate(`/tasks?highlight=${t.id}`)}>
                    <div>
                      <strong>{t.title}</strong>
                      <small>
                        {(t as any).client?.name || ''}
                        {t.due_date && `${(t as any).client?.name ? ' · ' : ''}${tr('scadenza {date}', { date: formatDate(t.due_date) })}`}
                      </small>
                    </div>
                    {overdue && <span className="pd-status stop"><i />{tr('Scaduto')}</span>}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Opportunities */}
        <section className="pd-panel" style={accent(PALM)}>
          <div className="pd-panel-head">
            <h2>
              {tr('Opportunità aperte')}<span className="cdx-count">({activeOpps.length})</span>
              {pipelineValue > 0 && <span className="cdx-sub">{fmtEur(pipelineValue, { maximumFractionDigits: 0 })}</span>}
            </h2>
            <button className="pd-btn pd-btn-sm" onClick={() => navigate('/opportunities')}>{tr('Vedi tutte')}</button>
          </div>
          {activeOpps.length === 0 ? (
            <p className="pd-empty">{tr('Nessuna opportunità aperta')}</p>
          ) : (
            <div className="pd-list">
              {activeOpps.slice(0, 5).map(o => (
                <button key={o.id} className="pd-row" onClick={() => navigate(`/opportunities/${o.id}`)}>
                  <div>
                    <strong>{o.title}</strong>
                    <small>
                      {o.client?.name || '-'} · {OPP_STATUS[o.status] ? tr(OPP_STATUS[o.status]) : o.status}
                      {o.expected_close_date && ` · ${tr('chiusura {date}', { date: formatDate(o.expected_close_date) })}`}
                    </small>
                  </div>
                  {Number(o.estimated_value) > 0 && (
                    <span className="pd-row-amount">{fmtEur(o.estimated_value, { currency: o.currency || 'EUR', maximumFractionDigits: 0 })}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Top articles */}
      {canViewRevenue && (stats?.top_articles || []).length > 0 && (
        <section className="pd-panel" style={accent(SUDAN)}>
          <div className="pd-panel-head">
            <h2>{tr('Articoli più venduti')}</h2>
            <button className="pd-btn pd-btn-sm" onClick={() => navigate('/amministrazione/fatturato')}>{tr('Articoli')}</button>
          </div>
          <div className="pd-list">
            {stats.top_articles.slice(0, 6).map((a: any, i: number) => (
              <div key={`${a.article_code}-${i}`} className="pd-row pd-row-static">
                <div>
                  <strong>{a.article_code}{a.description ? ` · ${a.description}` : ''}</strong>
                  <small>{fmtNum(a.total_quantity, { maximumFractionDigits: 2 })} {a.unit || ''}</small>
                </div>
                <span className="pd-row-amount">{fmtEur(a.total_revenue, { maximumFractionDigits: 0 })}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Claims */}
      <section className="pd-panel" style={accent(SPICE)}>
        <div className="pd-panel-head">
          <h2>
            {tr('Reclami')}<span className="cdx-count">({claims.length})</span>
            {openClaims.length > 0 && <span className="cdx-sub">{tr('{n} aperti', { n: openClaims.length })}</span>}
          </h2>
          <button className="pd-btn pd-btn-sm" onClick={() => navigate('/claims')}>{tr('Vedi tutti')}</button>
        </div>
        {claims.length === 0 ? (
          <p className="pd-empty">{tr('Nessun reclamo')}</p>
        ) : (
          <div className="pd-list">
            {[...claims].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 5).map(c => (
              <button key={c.id} className="pd-row" onClick={() => navigate(`/claims/${c.id}`)}>
                <div>
                  <strong>{formatDate(c.date)} · {c.client?.name || '-'}</strong>
                  {isGroup && c.company_id !== id && <small>{companyName(c.company_id)}</small>}
                </div>
                <span className={`pd-status ${c.status === 'open' || c.status === 'in_progress' ? 'pause' : 'ok'}`}>
                  <i />{CLAIM_STATUS[c.status] ? tr(CLAIM_STATUS[c.status]) : c.status}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default CompanyDetail;
