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
import '../styles/ClientDetail.css';

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');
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
      .sort((a, b) => new Date(b.visit_date).getTime() - new Date(a.visit_date).getTime()).slice(0, 5);
  }, [visits, id]);

  const openTodos = useMemo(() => {
    return todos.filter(t => t.client_id === id && t.status !== 'done' && t.status !== 'completed');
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

  if (loading) return <div className="cd-page"><div className="cd-loading">{tr('Caricamento...')}</div></div>;
  if (!client) return <div className="cd-page"><div className="cd-loading">{tr('Cliente non trovato')}</div></div>;

  const role = (client as any).role || 'cliente';
  const roleLabels: Record<string, string> = { cliente: tr('Cliente'), developer: tr('Developer'), 'architetto-designer': tr('Architetto/Designer') };
  const contacts = client.contacts || [];

  return (
    <div className="cd-page">
      {/* Header */}
      <div className="cd-header">
        <div className="cd-header-left">
          <button className="cd-back" onClick={() => navigate('/contacts')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
            {tr('Clienti')}
          </button>
          <h1>{client.name}</h1>
          <div className="cd-header-meta">
            <span className="cd-header-country">{client.country}{client.city ? `, ${client.city}` : ''}</span>
            <span className={`cd-role-badge role-${role === 'architetto-designer' ? 'architect' : role === 'developer' ? 'developer' : 'client'}`}>
              {roleLabels[role] || tr('Cliente')}
            </span>
          </div>
        </div>
      </div>

      {error && <div className="cd-alert cd-alert-error">{error}</div>}
      {success && <div className="cd-alert cd-alert-success">{success}</div>}

      {/* Info cards row */}
      <div className="cd-info-row">
        <div className="cd-info-card">
          <div className="cd-info-label">{tr('Fornitori')}</div>
          <div className="cd-info-value">{relatedCompanies.length > 0 ? relatedCompanies.join(', ') : tr('Nessuno per ora')}</div>
        </div>
        <div className="cd-info-card">
          <div className="cd-info-label">{tr('Ultimo incontro')}</div>
          <div className="cd-info-value">{clientVisits[0] ? formatDate(clientVisits[0].visit_date) : tr('Mai')}</div>
        </div>
        <div className="cd-info-card">
          <div className="cd-info-label">{tr('Follow-up aperti')}</div>
          <div className={`cd-info-value${openTodos.length > 0 ? ' alert' : ''}`}>{openTodos.length}</div>
        </div>
        <button className="cd-info-card cd-info-card-clickable" onClick={() => setShowContactsModal(true)} style={{ cursor: 'pointer', border: '1px solid var(--color-border)', background: 'var(--color-white)', padding: '1rem' }}>
          <div className="cd-info-label">{tr('Contatti')}</div>
          <div className="cd-info-value">{contacts.length}</div>
        </button>
      </div>

      {client.notes && (
        <div className="cd-notes-card">
          <div className="cd-notes-label">{tr('Note')}</div>
          <div className="cd-notes-text">{client.notes}</div>
        </div>
      )}

      {/* Client card: companies + one row per section */}
      <div className="cd-card cd-hub">
        <div className="cd-hub-label">{tr('Aziende con cui collabora')}</div>
        {companyChips.length > 0 ? (
          <div className="cd-hub-companies">
            {companyChips.map(c => (
              <button key={c.id} className="cd-hub-company" onClick={() => navigate(`/companies/${c.id}`)}>{c.name} ›</button>
            ))}
          </div>
        ) : (
          <div className="cd-hub-none">{tr('Nessuna azienda collegata.')} <button className="cd-link" onClick={() => navigate(`/contacts/${id}/edit`)}>{tr('Collega aziende')}</button></div>
        )}
        <div className="cd-hub-rows">
          {CLIENT_SECTIONS.filter(s => s.key !== 'fatture' || canViewRevenue(user)).map(s => (
            <button key={s.key} className="cd-hub-row" onClick={() => navigate(`/clients/${id}/${s.key}`)}>
              <span><strong>{tr(s.title)}</strong><small>{tr(s.sub)}</small></span>
              <span className="cd-hub-arrow">›</span>
            </button>
          ))}
          <button className="cd-hub-row" onClick={() => navigate(`/prezzi-clienti/${id}`)}>
            <span><strong>{tr('Prezzi clienti')}</strong><small>{tr('Prezzi, acquistato, listini e volumi per anno')}</small></span>
            <span className="cd-hub-arrow">›</span>
          </button>
        </div>
      </div>

      {id && <ChangeHistory clientId={id} />}

      {/* Sections */}
      <div className="cd-right-col">
          <div className="cd-card">
            <div className="cd-card-header">
              <h3>{tr('Attività')} ({openTodos.length})</h3>
              <div style={{ display: 'flex', gap: '1rem' }}>
                <button className="cd-link" onClick={() => navigate(`/todos/new?clientId=${id}&returnTo=/clients/${id}`)}>{tr('+ Crea')}</button>
                <button className="cd-link" onClick={() => navigate('/tasks')}>{tr('Vedi tutti')}</button>
              </div>
            </div>
            {openTodos.length === 0 ? (
              <div className="cd-empty">{tr('Nessuna attività')}</div>
            ) : (
              <div className="cd-list">
                {openTodos.slice(0, 5).map(t => (
                  <div key={t.id} className="cd-list-item" onClick={() => navigate(`/tasks?highlight=${t.id}`)}>
                    <div className="cd-list-main">
                      <div className="cd-list-title">{t.title}</div>
                      {t.due_date && <div className="cd-list-sub">{tr('Scadenza:')} {formatDate(t.due_date)}</div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="cd-card">
            <div className="cd-card-header">
              <h3>{tr('Reclami')} ({clientClaims.length})</h3>
              <div style={{ display: 'flex', gap: '1rem' }}>
                <button className="cd-link" onClick={() => navigate(`/claims/new?clientId=${id}&returnTo=/clients/${id}`)}>{tr('+ Crea')}</button>
                <button className="cd-link" onClick={() => navigate('/claims')}>{tr('Vedi tutti')}</button>
              </div>
            </div>
            {clientClaims.length === 0 ? (
              <div className="cd-empty">{tr('Ancora nessun reclamo')}</div>
            ) : (
              <div className="cd-list">
                {clientClaims.map(c => (
                  <div key={c.id} className="cd-list-item" onClick={() => navigate(`/claims?highlight=${c.id}`)}>
                    <div className="cd-list-main">
                      <div className="cd-list-title">{formatDate(c.date)}</div>
                      <div className="cd-list-sub">{c.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="cd-card">
            <div className="cd-card-header">
              <h3>{tr('Showroom')} ({clientShowrooms.length})</h3>
              <div style={{ display: 'flex', gap: '1rem' }}>
                <button className="cd-link" onClick={() => navigate(`/showrooms/new?clientId=${id}&returnTo=/clients/${id}`)}>{tr('+ Crea')}</button>
                <button className="cd-link" onClick={() => navigate(`/showrooms?clientId=${id}`)}>{tr('Vedi tutti')}</button>
              </div>
            </div>
            {clientShowrooms.length === 0 ? (
              <div className="cd-empty">{tr('Ancora nessuno showroom')}</div>
            ) : (
              <div className="cd-list">
                {clientShowrooms.map(s => {
                  const statusLabels: Record<string, string> = { open: tr('In attività'), closed: tr('Chiuso'), opening: tr('In apertura'), none: tr('Nessuno') };
                  return (
                    <div key={s.id} className="cd-list-item" onClick={() => navigate(`/showrooms/${s.id}`)}>
                      <div className="cd-list-main">
                        <div className="cd-list-title">{s.name}</div>
                        <div className="cd-list-sub">
                          {statusLabels[s.status] || s.status}
                          {s.city && ` · ${s.city}`}
                          {s.sqm && ` · ${s.sqm} ${tr('mq')}`}
                        </div>
                      </div>
                      <span className={`cd-report-badge ${s.status === 'open' ? 'ready' : s.status === 'opening' ? 'ready' : 'missing'}`}>
                        {statusLabels[s.status] || s.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="cd-card">
            <div className="cd-card-header">
              <h3>{tr('Referral')}</h3>
            </div>
            <ClientReferrals
              clientId={id!}
              clientName={client.name}
              allClients={allClients}
              isAdmin={isAdmin}
            />
          </div>

          {referralData.length > 0 && (
            <div className="cd-card">
              <div className="cd-card-header">
                <h3>{tr('Clienti collegati')}</h3>
              </div>
              {referralData.map(rd => {
                const roleLabelsIt: Record<string, string> = { cliente: tr('Cliente'), developer: tr('Developer'), 'architetto-designer': tr('Arch/Design') };
                const dirLabel = rd.direction === 'referral_to' ? tr('↗ Il suo cliente di riferimento è') : tr('↙ Cliente di riferimento per:');
                const dirColor = rd.direction === 'referral_to' ? '#3C6B94' : '#6a7e3d';
                const hasData = rd.visits.length > 0 || rd.todos.length > 0 || rd.projects.length > 0 || rd.claims.length > 0 || rd.showrooms.length > 0;
                return (
                  <div key={rd.clientId} style={{ marginBottom: '1.25rem', paddingBottom: '1.25rem', borderBottom: '1px solid var(--color-border)' }}>
                    {/* Client header */}
                    <div style={{ marginBottom: '0.75rem' }}>
                      <div style={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: dirColor, marginBottom: 4 }}>{dirLabel}</div>
                      <button
                        onClick={() => navigate(`/clients/${rd.clientId}`)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', gap: 8 }}
                      >
                        <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--color-text)' }}>{rd.clientName}</span>
                        <span style={{ fontSize: '0.72rem', padding: '2px 8px', borderRadius: 20, background: 'var(--color-bg)', color: 'var(--color-text-secondary)', fontWeight: 600 }}>
                          {roleLabelsIt[rd.clientRole] || rd.clientRole || tr('Cliente')}
                        </span>
                      </button>
                    </div>
                    {!hasData ? (
                      <div className="cd-empty" style={{ fontSize: '0.82rem' }}>{tr('Nessuna attività registrata')}</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        {rd.visits.length > 0 && (
                          <div>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 4 }}>{tr('Incontri recenti')}</div>
                            <div className="cd-list" style={{ marginTop: 0 }}>
                              {rd.visits.map(v => {
                                const reportCount = (v.reports || []).filter((r: any) => r.section !== METADATA_SECTION).length;
                                return (
                                  <div key={v.id} className="cd-list-item" onClick={() => navigate(`/visits/${v.id}`)}>
                                    <div className="cd-list-main">
                                      <div className="cd-list-title">{formatDate(v.visit_date)}</div>
                                      <div className="cd-list-sub">{tr('da {name}', { name: v.visited_by_user?.name || '-' })}</div>
                                    </div>
                                    <span className={`cd-report-badge ${reportCount > 0 ? 'ready' : 'missing'}`}>{reportCount > 0 ? tr('{n} report', { n: reportCount }) : tr('Nessun report')}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                        {rd.todos.length > 0 && (
                          <div>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 4 }}>{tr('Attività aperte')} ({rd.todos.length})</div>
                            <div className="cd-list" style={{ marginTop: 0 }}>
                              {rd.todos.slice(0, 5).map(t => (
                                <div key={t.id} className="cd-list-item" onClick={() => navigate(`/tasks?highlight=${t.id}`)}>
                                  <div className="cd-list-main">
                                    <div className="cd-list-title">{t.title}</div>
                                    {t.due_date && <div className="cd-list-sub">{tr('Scadenza:')} {formatDate(t.due_date)}</div>}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {rd.projects.length > 0 && (
                          <div>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 4 }}>{tr('Progetti')} ({rd.projects.length})</div>
                            <div className="cd-list" style={{ marginTop: 0 }}>
                              {rd.projects.map(p => (
                                <div key={p.id} className="cd-list-item" onClick={() => navigate(`/projects?highlight=${p.id}`)}>
                                  <div className="cd-list-main">
                                    <div className="cd-list-title">{p.project_name || tr('Progetto #{n}', { n: p.project_number })}</div>
                                    <div className="cd-list-sub">{p.status}</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {rd.claims.length > 0 && (
                          <div>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 4 }}>{tr('Reclami')} ({rd.claims.length})</div>
                            <div className="cd-list" style={{ marginTop: 0 }}>
                              {rd.claims.map(c => (
                                <div key={c.id} className="cd-list-item" onClick={() => navigate(`/claims?highlight=${c.id}`)}>
                                  <div className="cd-list-main">
                                    <div className="cd-list-title">{formatDate(c.date)}</div>
                                    <div className="cd-list-sub">{c.status}</div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {rd.showrooms.length > 0 && (
                          <div>
                            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--color-text-secondary)', textTransform: 'uppercase', letterSpacing: '.04em', marginBottom: 4 }}>{tr('Showroom')} ({rd.showrooms.length})</div>
                            <div className="cd-list" style={{ marginTop: 0 }}>
                              {rd.showrooms.map(s => {
                                const statusLabels: Record<string, string> = { open: tr('In attività'), closed: tr('Chiuso'), opening: tr('In apertura'), none: tr('Nessuno') };
                                return (
                                  <div key={s.id} className="cd-list-item" onClick={() => navigate(`/showrooms/${s.id}`)}>
                                    <div className="cd-list-main">
                                      <div className="cd-list-title">{s.name}</div>
                                      <div className="cd-list-sub">{statusLabels[s.status] || s.status}{s.city ? ` · ${s.city}` : ''}</div>
                                    </div>
                                    <span className={`cd-report-badge ${s.status === 'open' || s.status === 'opening' ? 'ready' : 'missing'}`}>{statusLabels[s.status] || s.status}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}


        </div>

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
