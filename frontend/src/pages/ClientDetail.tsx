import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { Client, ClientContact, Visit, TodoItem, Company, Project, Claim, Showroom } from '../types';
import { METADATA_SECTION } from '../utils/visitMetadata';
import { ClientReferrals } from '../components/ClientReferrals';
import { CLIENT_SECTIONS, canViewRevenue } from './ClientSection';
import { ChangeHistory } from '../components/ChangeHistory';
import { tr } from '../i18n';
import '../styles/ProjectDetail.css';
import '../styles/ClientDetail.css';

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');

// Pantone 2027 accents (same as ProjectDetail)
const P = '#6F303A';      // Tibetan Red
const SPICE = '#AF6047';  // Spice Route
const SUDAN = '#A46F37';  // Sudan Brown
const TIGER = '#937D64';  // Tiger's Eye
const PALM = '#B0AF6A';   // Palm
const AQUA = '#94CCCF';   // Aqua Splash

const MEETING: Record<string, string> = { in_person: 'Di persona', call: 'Telefonata', video_call: 'Videochiamata' };
const VISITS_SHOWN = 8;

const Card: React.FC<{ title: string; accent?: string; icon?: string; wide?: boolean; children: React.ReactNode }> = ({ title, accent, icon, wide, children }) => (
  <section className={`pd-card${wide ? ' pd-card-wide' : ''}`} style={accent ? ({ '--pd-accent': accent } as React.CSSProperties) : undefined}>
    <h3 className="pd-card-title">{icon && <span className="pd-card-icon" aria-hidden>{icon}</span>}{title}</h3>
    {children}
  </section>
);

const EMPTY_CONTACT = { name: '', role: '', email: '', phone: '', wechat: '', notes: '' };

export const ClientDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin';

  const [client, setClient] = useState<Client | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [showrooms, setShowrooms] = useState<Showroom[]>([]);
  const [allClients, setAllClients] = useState<any[]>([]);
  const [developerProjects, setDeveloperProjects] = useState<Project[]>([]);
  const [architectProjects, setArchitectProjects] = useState<Project[]>([]);
  const [userAreaCompanyIds, setUserAreaCompanyIds] = useState<string[]>([]);
  const [referralData, setReferralData] = useState<{
    clientId: string; clientName: string; clientRole: string;
    direction: 'referral_to' | 'referral_from';
    visits: Visit[]; todos: TodoItem[]; projects: Project[]; claims: Claim[]; showrooms: Showroom[];
  }[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Contact form
  const [showContactForm, setShowContactForm] = useState(false);
  const [editingContactId, setEditingContactId] = useState<string | null>(null);
  const [contactForm, setContactForm] = useState(EMPTY_CONTACT);
  const [deleteContactConfirm, setDeleteContactConfirm] = useState<ClientContact | null>(null);
  const [showContactsModal, setShowContactsModal] = useState(false);
  const [showAllVisits, setShowAllVisits] = useState(false);

  useEffect(() => { loadData(); }, [id]);
  useEffect(() => {
    if (success) { const t = setTimeout(() => setSuccess(''), 4000); return () => clearTimeout(t); }
  }, [success]);

  const loadData = async () => {
    if (!id) return;
    try {
      setLoading(true);
      try { const r = await apiService.getClient(id); if (r.success && r.data) setClient(r.data); } catch {}
      try { const r = await apiService.getVisits({ client_id: id }); if (r.success && r.data) setVisits(r.data); } catch {}
      try { const r = await apiService.getTodos({ clientId: id }); if (r.success) setTodos(Array.isArray(r.data) ? r.data : []); } catch {}
      try { const r = await apiService.getCompanies(); if (r.success && r.data) setCompanies(r.data); } catch {}
      try { const r = await apiService.getProjects({ client_id: id }); if (r.success) setProjects(Array.isArray(r.data) ? r.data : []); } catch {}
      try { const r = await apiService.getClaims({ client_id: id }); if (r.success) setClaims(Array.isArray(r.data) ? r.data : []); } catch {}
      try { const r = await apiService.getShowrooms({ clientId: id }); if (r.success) setShowrooms(Array.isArray(r.data) ? r.data : []); } catch {}
      try { const r = await apiService.getClients(); if (r.success && r.data) setAllClients(r.data); } catch {}
      try { const r = await apiService.getProjects({ developer_client_id: id }); if (r.success) setDeveloperProjects(Array.isArray(r.data) ? r.data : []); } catch {}
      try { const r = await apiService.getProjects({ architect_client_id: id }); if (r.success) setArchitectProjects(Array.isArray(r.data) ? r.data : []); } catch {}
      // Load data for related (referral) clients — only referral_from (they refer to this client)
      try {
        const relsRes = await apiService.getClientReferrals(id);
        if (relsRes.success && relsRes.data && relsRes.data.length > 0) {
          // Only show clients where the CURRENT client is the main/reference client (others refer to it)
          const fromRels = (relsRes.data as any[]).filter(rel => rel.to_client_id === id);
          const relDataArr = await Promise.all(fromRels.map(async (rel: any) => {
            const relClientId = rel.from_client_id;
            const relClientName = rel.from_name;
            const relClientRole = rel.from_role;
            const direction: 'referral_from' = 'referral_from';
            const [vr, tr, pr, cr, sr] = await Promise.all([
              apiService.getVisits({ client_id: relClientId } as any).catch(() => ({ success: false, data: [] })),
              apiService.getTodos({ clientId: relClientId } as any).catch(() => ({ success: false, data: [] })),
              apiService.getProjects({ client_id: relClientId } as any).catch(() => ({ success: false, data: [] })),
              apiService.getClaims({ client_id: relClientId } as any).catch(() => ({ success: false, data: [] })),
              apiService.getShowrooms({ clientId: relClientId } as any).catch(() => ({ success: false, data: [] })),
            ]);
            return {
              clientId: relClientId, clientName: relClientName, clientRole: relClientRole, direction,
              visits: vr.success ? ([...(vr.data || [])].sort((a: any, b: any) => new Date(b.visit_date).getTime() - new Date(a.visit_date).getTime()).slice(0, 5) as Visit[]) : [],
              todos: tr.success ? ((Array.isArray(tr.data) ? tr.data : []).filter((t: any) => t.status !== 'done' && t.status !== 'completed') as TodoItem[]) : [],
              projects: pr.success ? ([...(Array.isArray(pr.data) ? pr.data : [])].sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5) as Project[]) : [],
              claims: cr.success ? ([...(Array.isArray(cr.data) ? cr.data : [])].sort((a: any, b: any) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5) as Claim[]) : [],
              showrooms: sr.success ? ((Array.isArray(sr.data) ? sr.data : []) as Showroom[]) : [],
            };
          }));
          setReferralData(relDataArr);
        }
      } catch {}
      if (!isAdmin) {
        try { const r = await apiService.getMyAreas(); if (r.success && r.data) setUserAreaCompanyIds(r.data.companies?.map((c: any) => c.id) || []); } catch {}
      }
    } finally { setLoading(false); }
  };

  const getCompanyName = (cid: string) => companies.find(c => c.id === cid)?.name || '-';

  const clientVisits = useMemo(() => {
    return [...visits].filter(v => v.client_id === id)
      .sort((a, b) => new Date(b.visit_date).getTime() - new Date(a.visit_date).getTime());
  }, [visits, id]);

  const openTodos = useMemo(() => {
    return todos.filter(t => t.client_id === id && t.status !== 'done' && (t.status as string) !== 'completed');
  }, [todos, id]);

  const clientProjects = useMemo(() => {
    return projects.filter(p => p.client_id === id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5);
  }, [projects, id]);

  const clientClaims = useMemo(() => {
    return claims.filter(c => c.client_id === id)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 5);
  }, [claims, id]);

  const clientShowrooms = useMemo(() => {
    return showrooms.filter(s => s.client_id === id);
  }, [showrooms, id]);

  const relatedCompanies = useMemo(() => {
    let cc = (client as any)?.clientCompanies || [];
    // Non-admin: filter to only their area companies
    if (!isAdmin && userAreaCompanyIds.length > 0) {
      cc = cc.filter((c: any) => userAreaCompanyIds.includes(c.company_id));
    }
    if (cc.length > 0) {
      return cc.map((c: any) => c.company?.name || getCompanyName(c.company_id)).filter((n: string) => n !== '-');
    }
    const ids = new Set<string>();
    for (const v of visits.filter(v => v.client_id === id)) {
      for (const r of (v.reports || [])) {
        if (r.section !== METADATA_SECTION && r.company_id) ids.add(r.company_id);
      }
    }
    return [...ids].map(cid => getCompanyName(cid)).filter(n => n !== '-');
  }, [client, visits, id, companies, isAdmin, userAreaCompanyIds]);

  // Companies the client works with, with ids, for the clickable chips at the top
  const companyChips = useMemo(() => {
    let cc: any[] = (client as any)?.clientCompanies || [];
    if (!isAdmin && userAreaCompanyIds.length > 0) cc = cc.filter((c: any) => userAreaCompanyIds.includes(c.company_id));
    return cc.map((c: any) => ({ id: c.company_id as string, name: (c.company?.name || getCompanyName(c.company_id)) as string }))
      .filter(c => c.name && c.name !== '-')
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [client, companies, isAdmin, userAreaCompanyIds]);

  // ---- Contact handlers ----
  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !contactForm.name.trim()) return;
    setError('');
    try {
      if (editingContactId) {
        await apiService.updateClientContact(editingContactId, contactForm);
        setSuccess(tr('Contatto aggiornato'));
      } else {
        await apiService.addClientContact(id, contactForm);
        setSuccess(tr('Contatto aggiunto'));
      }
      resetContactForm();
      loadData();
    } catch (err) { setError((err as Error).message || tr('Errore nel salvataggio del contatto')); }
  };

  const handleEditContact = (contact: ClientContact) => {
    setEditingContactId(contact.id);
    setContactForm({
      name: contact.name || '', role: contact.role || '', email: contact.email || '',
      phone: contact.phone || '', wechat: contact.wechat || '', notes: contact.notes || '',
    });
    setShowContactForm(true);
  };

  const handleDeleteContact = async () => {
    if (!deleteContactConfirm) return;
    try {
      await apiService.deleteClientContact(deleteContactConfirm.id);
      setSuccess(tr('Contatto eliminato'));
      setDeleteContactConfirm(null);
      loadData();
    } catch (err) { setError((err as Error).message || tr('Errore nell\'eliminazione del contatto')); }
  };

  const resetContactForm = () => {
    setContactForm(EMPTY_CONTACT);
    setEditingContactId(null);
    setShowContactForm(false);
  };

  if (loading) return <div className="pd-page"><div className="cd-loading">{tr('Caricamento...')}</div></div>;
  if (!client) return <div className="pd-page"><div className="cd-loading">{tr('Cliente non trovato')}</div></div>;

  const role = (client as any).role || 'cliente';
  const roleLabels: Record<string, string> = { cliente: tr('Cliente'), developer: tr('Developer'), 'architetto-designer': tr('Architetto/Designer') };
  const roleClass = role === 'architetto-designer' ? 'role-architect' : role === 'developer' ? 'role-developer' : 'role-client';
  const contacts = client.contacts || [];
  const showroomLabels: Record<string, string> = { open: tr('In attività'), closed: tr('Chiuso'), opening: tr('In apertura'), none: tr('Nessuno') };
  const showroomClass = (s: string) => (s === 'open' ? 'ok' : s === 'opening' ? 'done' : 'stop');

  return (
    <div className="pd-page">
      <button className="pd-back" onClick={() => navigate('/contacts')}>← {tr('Clienti')}</button>

      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className={`pd-chip cdx-chip-role ${roleClass}`}>{roleLabels[role] || tr('Cliente')}</span>
            {client.country && <span className="pd-chip pd-chip-soft">{client.country}</span>}
            {openTodos.length > 0 && <span className="pd-status pause"><i />{tr('Follow-up aperti')}: {openTodos.length}</span>}
          </div>
          <h1 className="pd-title">{client.name}</h1>
          <p className="pd-subtitle">{[client.city, client.country].filter(Boolean).join(', ') || '—'}</p>
        </div>
      </header>

      {error && <div className="cd-alert cd-alert-error">{error}</div>}
      {success && <div className="cd-alert cd-alert-success">{success}</div>}

      {/* Key figures */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={{ '--pd-accent': SPICE } as React.CSSProperties}>
          <span>{tr('Fornitori')}</span>
          <strong className="cdx-kpi-text">{relatedCompanies.length > 0 ? relatedCompanies.join(', ') : tr('Nessuno per ora')}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': SUDAN } as React.CSSProperties}>
          <span>{tr('Ultimo incontro')}</span>
          <strong>{clientVisits[0] ? formatDate(clientVisits[0].visit_date) : tr('Mai')}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': P } as React.CSSProperties}>
          <span>{tr('Follow-up aperti')}</span>
          <strong className={openTodos.length > 0 ? 'cdx-alert' : undefined}>{openTodos.length}</strong>
        </div>
        <button className="pd-kpi" style={{ '--pd-accent': AQUA } as React.CSSProperties} onClick={() => setShowContactsModal(true)}>
          <span>{tr('Contatti')}</span>
          <strong>{contacts.length}</strong>
          <small className="pd-row-go">{tr('Vedi')} →</small>
        </button>
      </div>

      <div className="pd-grid">
        {/* Companies the client works with */}
        <Card title={tr('Aziende con cui collabora')} accent={SPICE} icon="●" wide={!client.notes}>
          {companyChips.length > 0 ? (
            <div className="cdx-chips">
              {companyChips.map(c => (
                <button key={c.id} className="cdx-company" onClick={() => navigate(`/companies/${c.id}`)}>{c.name} ›</button>
              ))}
            </div>
          ) : (
            <p className="cdx-none">{tr('Nessuna azienda collegata.')} <button onClick={() => navigate(`/contacts/${id}/edit`)}>{tr('Collega aziende')}</button></p>
          )}
        </Card>

        {client.notes && (
          <Card title={tr('Note')} accent={TIGER} icon="✎">
            <p className="pd-note">{client.notes}</p>
          </Card>
        )}
      </div>

      {/* Client card: one row per section */}
      <section className="pd-panel" style={{ '--pd-accent': P } as React.CSSProperties}>
        <div className="pd-panel-head"><h2>{tr('Scheda cliente')}</h2></div>
        <div className="cdx-hub">
          {CLIENT_SECTIONS.filter(s => s.key !== 'viaggi' && (s.key !== 'fatture' || canViewRevenue(user))).map(s => (
            <button key={s.key} className="pd-row" onClick={() => navigate(`/clients/${id}/${s.key}`)}>
              <div><strong>{tr(s.title)}</strong><small>{tr(s.sub)}</small></div>
              <span className="pd-row-go">›</span>
            </button>
          ))}
          <button className="pd-row" onClick={() => navigate(`/prezzi-clienti/${id}`)}>
            <div><strong>{tr('Prezzi clienti')}</strong><small>{tr('Prezzi, acquistato, listini e volumi per anno')}</small></div>
            <span className="pd-row-go">›</span>
          </button>
        </div>
      </section>

      <div className="cdx-panels">
        {/* Tasks */}
        <section className="pd-panel" style={{ '--pd-accent': SUDAN } as React.CSSProperties}>
          <div className="pd-panel-head">
            <h2>{tr('Attività')}<span className="cdx-count">({openTodos.length})</span></h2>
            <div className="cdx-actions">
              <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/todos/new?clientId=${id}&returnTo=/clients/${id}`)}>{tr('+ Crea')}</button>
              <button className="pd-btn pd-btn-sm" onClick={() => navigate('/tasks')}>{tr('Vedi tutti')}</button>
            </div>
          </div>
          {openTodos.length === 0 ? (
            <p className="pd-empty">{tr('Nessuna attività')}</p>
          ) : (
            <div className="pd-list">
              {openTodos.slice(0, 5).map(t => (
                <button key={t.id} className="pd-row" onClick={() => navigate(`/tasks?highlight=${t.id}`)}>
                  <div>
                    <strong>{t.title}</strong>
                    {t.due_date && <small>{tr('Scadenza:')} {formatDate(t.due_date)}</small>}
                  </div>
                  <span className="pd-row-go">→</span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Claims */}
        <section className="pd-panel" style={{ '--pd-accent': SPICE } as React.CSSProperties}>
          <div className="pd-panel-head">
            <h2>{tr('Reclami')}<span className="cdx-count">({clientClaims.length})</span></h2>
            <div className="cdx-actions">
              <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/claims/new?clientId=${id}&returnTo=/clients/${id}`)}>{tr('+ Crea')}</button>
              <button className="pd-btn pd-btn-sm" onClick={() => navigate('/claims')}>{tr('Vedi tutti')}</button>
            </div>
          </div>
          {clientClaims.length === 0 ? (
            <p className="pd-empty">{tr('Ancora nessun reclamo')}</p>
          ) : (
            <div className="pd-list">
              {clientClaims.map(c => (
                <button key={c.id} className="pd-row" onClick={() => navigate(`/claims?highlight=${c.id}`)}>
                  <div>
                    <strong>{formatDate(c.date)}</strong>
                    <small>{c.status}</small>
                  </div>
                  <span className="pd-row-go">→</span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Showrooms */}
      <section className="pd-panel" style={{ '--pd-accent': PALM } as React.CSSProperties}>
        <div className="pd-panel-head">
          <h2>{tr('Showroom')}<span className="cdx-count">({clientShowrooms.length})</span></h2>
          <div className="cdx-actions">
            <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/showrooms/new?clientId=${id}&returnTo=/clients/${id}`)}>{tr('+ Crea')}</button>
            <button className="pd-btn pd-btn-sm" onClick={() => navigate(`/showrooms?clientId=${id}`)}>{tr('Vedi tutti')}</button>
          </div>
        </div>
        {clientShowrooms.length === 0 ? (
          <p className="pd-empty">{tr('Ancora nessuno showroom')}</p>
        ) : (
          <div className="pd-list">
            {clientShowrooms.map(s => (
              <button key={s.id} className="pd-row" onClick={() => navigate(`/showrooms/${s.id}`)}>
                <div>
                  <strong>{s.name}</strong>
                  <small>
                    {showroomLabels[s.status] || s.status}
                    {s.city && ` · ${s.city}`}
                    {s.sqm && ` · ${s.sqm} ${tr('mq')}`}
                  </small>
                </div>
                <span className="pd-row-amount">
                  <span className={`pd-status ${showroomClass(s.status)}`}><i />{showroomLabels[s.status] || s.status}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Referrals */}
      <section className="pd-panel" style={{ '--pd-accent': AQUA } as React.CSSProperties}>
        <div className="pd-panel-head"><h2>{tr('Referral')}</h2></div>
        <ClientReferrals
          clientId={id!}
          clientName={client.name}
          allClients={allClients}
          isAdmin={isAdmin}
        />
      </section>

      {referralData.length > 0 && (
        <section className="pd-panel" style={{ '--pd-accent': TIGER } as React.CSSProperties}>
          <div className="pd-panel-head"><h2>{tr('Clienti collegati')}</h2></div>
          {referralData.map(rd => {
            const roleLabelsIt: Record<string, string> = { cliente: tr('Cliente'), developer: tr('Developer'), 'architetto-designer': tr('Arch/Design') };
            const dirLabel = rd.direction === 'referral_to' ? tr('↗ Il suo cliente di riferimento è') : tr('↙ Cliente di riferimento per:');
            const dirColor = rd.direction === 'referral_to' ? P : '#5F6230';
            const hasData = rd.visits.length > 0 || rd.todos.length > 0 || rd.projects.length > 0 || rd.claims.length > 0 || rd.showrooms.length > 0;
            return (
              <div key={rd.clientId} className="cdx-ref">
                <div className="cdx-ref-dir" style={{ color: dirColor }}>{dirLabel}</div>
                <button className="cdx-ref-name" onClick={() => navigate(`/clients/${rd.clientId}`)}>
                  {rd.clientName}
                  <span className="pd-chip">{roleLabelsIt[rd.clientRole] || rd.clientRole || tr('Cliente')}</span>
                </button>
                {!hasData ? (
                  <p className="pd-empty" style={{ marginTop: '0.5rem' }}>{tr('Nessuna attività registrata')}</p>
                ) : (
                  <div className="cdx-ref-groups">
                    {rd.visits.length > 0 && (
                      <div>
                        <div className="cdx-ref-label">{tr('Incontri recenti')}</div>
                        <div className="pd-list">
                          {rd.visits.map(v => {
                            const reportCount = (v.reports || []).filter((r: any) => r.section !== METADATA_SECTION).length;
                            return (
                              <button key={v.id} className="pd-row" onClick={() => navigate(`/visits/${v.id}`)}>
                                <div>
                                  <strong>{formatDate(v.visit_date)}</strong>
                                  <small>{tr('da {name}', { name: v.visited_by_user?.name || '-' })}</small>
                                </div>
                                <span className={`pd-status ${reportCount > 0 ? 'ok' : 'pause'}`}><i />{reportCount > 0 ? tr('{n} report', { n: reportCount }) : tr('Nessun report')}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {rd.todos.length > 0 && (
                      <div>
                        <div className="cdx-ref-label">{tr('Attività aperte')} ({rd.todos.length})</div>
                        <div className="pd-list">
                          {rd.todos.slice(0, 5).map(t => (
                            <button key={t.id} className="pd-row" onClick={() => navigate(`/tasks?highlight=${t.id}`)}>
                              <div>
                                <strong>{t.title}</strong>
                                {t.due_date && <small>{tr('Scadenza:')} {formatDate(t.due_date)}</small>}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {rd.projects.length > 0 && (
                      <div>
                        <div className="cdx-ref-label">{tr('Progetti')} ({rd.projects.length})</div>
                        <div className="pd-list">
                          {rd.projects.map(p => (
                            <button key={p.id} className="pd-row" onClick={() => navigate(`/projects?highlight=${p.id}`)}>
                              <div>
                                <strong>{p.project_name || tr('Progetto #{n}', { n: p.project_number })}</strong>
                                <small>{p.status}</small>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {rd.claims.length > 0 && (
                      <div>
                        <div className="cdx-ref-label">{tr('Reclami')} ({rd.claims.length})</div>
                        <div className="pd-list">
                          {rd.claims.map(c => (
                            <button key={c.id} className="pd-row" onClick={() => navigate(`/claims?highlight=${c.id}`)}>
                              <div>
                                <strong>{formatDate(c.date)}</strong>
                                <small>{c.status}</small>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {rd.showrooms.length > 0 && (
                      <div>
                        <div className="cdx-ref-label">{tr('Showroom')} ({rd.showrooms.length})</div>
                        <div className="pd-list">
                          {rd.showrooms.map(s => (
                            <button key={s.id} className="pd-row" onClick={() => navigate(`/showrooms/${s.id}`)}>
                              <div>
                                <strong>{s.name}</strong>
                                <small>{showroomLabels[s.status] || s.status}{s.city ? ` · ${s.city}` : ''}</small>
                              </div>
                              <span className={`pd-status ${showroomClass(s.status)}`}><i />{showroomLabels[s.status] || s.status}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Visits to this client (all of them, newest first) */}
      <section className="pd-panel" style={{ '--pd-accent': SUDAN } as React.CSSProperties}>
        <div className="pd-panel-head">
          <h2>{tr('Visite')}<span className="cdx-count">({clientVisits.length})</span></h2>
          <div className="cdx-actions">
            <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/visits/new?client=${encodeURIComponent(client.name)}&returnTo=/clients/${id}`)}>{tr('+ Crea')}</button>
            {clientVisits.length > VISITS_SHOWN && (
              <button className="pd-btn pd-btn-sm" onClick={() => setShowAllVisits(s => !s)}>
                {showAllVisits ? tr('Mostra meno') : tr('Mostra tutte ({n})', { n: clientVisits.length })}
              </button>
            )}
          </div>
        </div>
        {clientVisits.length === 0 ? (
          <p className="pd-empty">{tr('Ancora nessuna visita a questo cliente')}</p>
        ) : (
          <div className="pd-list">
            {(showAllVisits ? clientVisits : clientVisits.slice(0, VISITS_SHOWN)).map(v => {
              const reports = (v.reports || []).filter(r => r.section !== METADATA_SECTION);
              const names = [...new Set(reports.map(r => (r as any).company?.name || getCompanyName(r.company_id)).filter(n => n && n !== '-'))];
              const trip = (v as any).trip;
              return (
                <button key={v.id} className="pd-row" onClick={() => navigate(`/visits/${v.id}`)}>
                  <div>
                    <strong>{formatDate(v.visit_date)} · {tr(MEETING[v.meeting_type || ''] || 'Incontro')}{v.visited_by_user?.name ? ` · ${v.visited_by_user.name}` : ''}</strong>
                    <small>
                      {trip?.name ? `${tr('Viaggio:')} ${trip.name}` : tr('Fuori viaggio')}
                      {names.length > 0 && ` · ${names.join(', ')}`}
                    </small>
                  </div>
                  <span className="pd-row-amount">
                    <span className="pd-status ok"><i />{tr('{n} report', { n: reports.length })}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {id && <ChangeHistory clientId={id} />}

      {/* Contacts Modal */}
      {showContactsModal && (
        <div className="cd-modal-overlay" onClick={() => setShowContactsModal(false)}>
          <div className="cd-modal-content" onClick={e => e.stopPropagation()}>
            <div className="cd-modal-header">
              <h3>{tr('Contatti')} ({contacts.length})</h3>
              <button className="cd-modal-close" onClick={() => setShowContactsModal(false)}>×</button>
            </div>
            {contacts.length === 0 ? (
              <div className="cd-empty">{tr('Ancora nessun contatto')}</div>
            ) : (
              <div className="cd-contacts-list">
                {contacts.map(contact => (
                  <div key={contact.id} className="cd-contact-card">
                    <div className="cd-contact-main">
                      <div className="cd-contact-name">{contact.name}</div>
                      {contact.role && <div className="cd-contact-role">{contact.role}</div>}
                    </div>
                    <div className="cd-contact-details">
                      {contact.email && <div className="cd-contact-field"><span className="cd-field-label">Email</span> <a href={`mailto:${contact.email}`}>{contact.email}</a></div>}
                      {contact.phone && <div className="cd-contact-field"><span className="cd-field-label">{tr('Telefono')}</span> <a href={`tel:${contact.phone}`}>{contact.phone}</a></div>}
                      {contact.wechat && <div className="cd-contact-field"><span className="cd-field-label">WeChat</span> {contact.wechat}</div>}
                      {contact.notes && <div className="cd-contact-field"><span className="cd-field-label">{tr('Note')}</span> {contact.notes}</div>}
                      {((contact as any).business_card_filename || (contact as any).business_card_back_filename) && (
                        <div className="cd-contact-field">
                          <span className="cd-field-label">{tr('Biglietto da visita')}</span>
                          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            {(contact as any).business_card_filename && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const res = await apiService.downloadBusinessCard(id!, contact.id, 'front');
                                    if (res.success && res.data?.url) window.open(res.data.url, '_blank');
                                  } catch {}
                                }}
                                style={{ background: 'none', border: 'none', color: 'var(--color-info)', cursor: 'pointer', padding: 0, fontSize: 'inherit', textDecoration: 'underline', textAlign: 'left' }}
                              >
                                {tr('Fronte:')} {(contact as any).business_card_filename}
                              </button>
                            )}
                            {(contact as any).business_card_back_filename && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    const res = await apiService.downloadBusinessCard(id!, contact.id, 'back');
                                    if (res.success && res.data?.url) window.open(res.data.url, '_blank');
                                  } catch {}
                                }}
                                style={{ background: 'none', border: 'none', color: 'var(--color-info)', cursor: 'pointer', padding: 0, fontSize: 'inherit', textDecoration: 'underline', textAlign: 'left' }}
                              >
                                {tr('Retro:')} {(contact as any).business_card_back_filename}
                              </button>
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
