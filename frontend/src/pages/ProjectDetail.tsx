import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { Project } from '../types';
import { fmtNum, itNumberFormat } from '../utils/numberFormat';
import { SamplesPanel } from '../components/SamplesPanel';
import { ProjectArticlesPanel } from '../components/ProjectArticlesPanel';
import { ChangeHistory } from '../components/ChangeHistory';
import { tr } from '../i18n';
import '../styles/ProjectDetail.css';

const formatDate = (d?: string) => d ? new Date(d).toLocaleDateString('it-IT') : '-';
const formatMonthYear = (d?: string, note?: string, yearOnly?: boolean) => {
  const m = d ? String(d).match(/^(\d{4})-(\d{2})/) : null;
  const date = !m ? '' : yearOnly ? m[1] : new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  const parts = [date, note?.trim()].filter(Boolean);
  return parts.length ? parts.join(' · ') : '-';
};
const formatCurrency = (v?: number) => v != null ? itNumberFormat({ style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(v) : '-';
const formatBytes = (b?: number) => {
  if (b == null) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
};

const Card: React.FC<{ title: string; accent?: string; icon?: string; wide?: boolean; children: React.ReactNode }> = ({ title, accent, icon, wide, children }) => (
  <section className={`pd-card${wide ? ' pd-card-wide' : ''}`} style={accent ? ({ '--pd-accent': accent } as React.CSSProperties) : undefined}>
    <h3 className="pd-card-title">{icon && <span className="pd-card-icon" aria-hidden>{icon}</span>}{title}</h3>
    {children}
  </section>
);

const Field: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="pd-field">
    <span className="pd-field-label">{label}</span>
    <span className={`pd-field-value${!value || value === '-' ? ' empty' : ''}`}>{value || '—'}</span>
  </div>
);

const STATUS_CLASS: Record<string, string> = { ATTIVO: 'ok', COMPLETATO: 'done', SOSPESO: 'pause', CANCELLATO: 'stop' };

export const ProjectDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [offers, setOffers] = useState<any[]>([]);
  const [savingProvisional, setSavingProvisional] = useState(false);
  const [offersTotal, setOffersTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Attachments
  const [attachments, setAttachments] = useState<any[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

  // Movements
  const [movements, setMovements] = useState<any[]>([]);
  const [newMovDate, setNewMovDate] = useState(new Date().toISOString().slice(0, 10));
  const [newMovAction, setNewMovAction] = useState('');
  const [savingMovement, setSavingMovement] = useState(false);
  const [editMovId, setEditMovId] = useState<string | null>(null);
  const [editMovDate, setEditMovDate] = useState('');
  const [editMovAction, setEditMovAction] = useState('');
  const [uploadingMovAtt, setUploadingMovAtt] = useState<string | null>(null);

  const loadAttachments = async () => {
    if (!id) return;
    try {
      const res = await apiService.getProjectAttachments(id);
      if (res.success && res.data) setAttachments(Array.isArray(res.data) ? res.data : []);
    } catch {}
  };

  const loadMovements = async () => {
    if (!id) return;
    try {
      const res = await apiService.getProjectMovements(id);
      if (res.success && res.data) setMovements(Array.isArray(res.data) ? res.data : []);
    } catch {}
  };

  useEffect(() => {
    if (!id) return;
    const loadProject = async () => {
      try {
        const res = await apiService.getProject(id);
        if (res.success && res.data) {
          setProject(res.data);
          try {
            const offersRes = await apiService.getOffers({ project_id: id });
            if (offersRes.success && offersRes.data) {
              setOffers(Array.isArray(offersRes.data) ? offersRes.data : []);
            }
          } catch {}
          try {
            const totalRes = await apiService.getProjectOffersTotal(id);
            if (totalRes.success && totalRes.data) setOffersTotal(Number(totalRes.data.offers_total || 0));
          } catch {}
          await loadAttachments();
          await loadMovements();
        } else {
          setError(tr('Progetto non trovato'));
        }
      } catch (err) {
        setError(tr('Errore nel caricamento del progetto'));
      } finally {
        setLoading(false);
      }
    };
    loadProject();
  }, [id]);

  // ---- Attachment handlers ----
  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!id || !e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    e.target.value = '';
    setUploadingAttachment(true);
    try {
      await apiService.uploadProjectAttachment(id, file);
      await loadAttachments();
    } catch {
      alert(tr('Errore durante il caricamento dell’allegato'));
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleDownloadAttachment = async (attachmentId: string) => {
    if (!id) return;
    try {
      const res = await apiService.downloadProjectAttachment(id, attachmentId);
      if (res.success && res.data?.url) window.open(res.data.url, '_blank');
    } catch {
      alert(tr('Errore durante il download'));
    }
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    if (!id || !window.confirm(tr('Eliminare questo allegato?'))) return;
    try {
      await apiService.deleteProjectAttachment(id, attachmentId);
      await loadAttachments();
    } catch {
      alert(tr('Errore durante l’eliminazione'));
    }
  };

  // ---- Movement handlers ----
  const handleAddMovement = async () => {
    if (!id || !newMovAction.trim()) return;
    setSavingMovement(true);
    try {
      await apiService.addProjectMovement(id, { date: newMovDate, action: newMovAction.trim() });
      setNewMovAction('');
      setNewMovDate(new Date().toISOString().slice(0, 10));
      await loadMovements();
    } catch {
      alert(tr('Errore durante il salvataggio del movimento'));
    } finally {
      setSavingMovement(false);
    }
  };

  const startEditMovement = (m: any) => {
    setEditMovId(m.id);
    setEditMovDate(m.date ? new Date(m.date).toISOString().slice(0, 10) : '');
    setEditMovAction(m.action || '');
  };

  const handleUpdateMovement = async () => {
    if (!id || !editMovId) return;
    try {
      await apiService.updateProjectMovement(id, editMovId, { date: editMovDate, action: editMovAction });
      setEditMovId(null);
      await loadMovements();
    } catch {
      alert(tr('Errore durante l’aggiornamento'));
    }
  };

  const handleDeleteMovement = async (movementId: string) => {
    if (!id || !window.confirm(tr('Eliminare questo movimento?'))) return;
    try {
      await apiService.deleteProjectMovement(id, movementId);
      await loadMovements();
    } catch {
      alert(tr('Errore durante l’eliminazione'));
    }
  };

  const handleUploadMovAtt = async (movementId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    if (!id || !e.target.files || e.target.files.length === 0) return;
    const file = e.target.files[0];
    e.target.value = '';
    setUploadingMovAtt(movementId);
    try {
      await apiService.uploadProjectMovementAttachment(id, movementId, file);
      await loadMovements();
    } catch {
      alert(tr('Errore durante il caricamento dell’allegato'));
    } finally {
      setUploadingMovAtt(null);
    }
  };

  const handleDownloadMovAtt = async (movementId: string, attachmentId: string) => {
    if (!id) return;
    try {
      const res = await apiService.downloadProjectMovementAttachment(id, movementId, attachmentId);
      if (res.success && res.data?.url) window.open(res.data.url, '_blank');
    } catch {
      alert(tr('Errore durante il download'));
    }
  };

  const handleDeleteMovAtt = async (movementId: string, attachmentId: string) => {
    if (!id || !window.confirm(tr('Eliminare questo allegato?'))) return;
    try {
      await apiService.deleteProjectMovementAttachment(id, movementId, attachmentId);
      await loadMovements();
    } catch {
      alert(tr('Errore durante l’eliminazione'));
    }
  };

  if (loading) return <div style={{ padding: '2rem', textAlign: 'center' }}>{tr('Caricamento...')}</div>;
  if (!project) return <div style={{ padding: '2rem', textAlign: 'center', color: 'red' }}>{error || tr('Non trovato')}</div>;

  const linkStyle: React.CSSProperties = { color: 'var(--pd-link)', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, background: 'none', border: 'none', padding: 0 };

  const P = '#6F303A';      // Tibetan Red
  const provisional: { item: string; quantity: string }[] = Array.isArray(project.provisional_items) && project.provisional_items.length
    ? project.provisional_items
    : (project.item || project.quantity ? [{ item: project.item || '', quantity: project.quantity || '' }] : []);
  const hasFinalOffer = offers.some(o => o.status === 'accepted');
  const toggleProvisional = async () => {
    try {
      setSavingProvisional(true);
      const res = await apiService.updateProject(project.id, { provisional_closed: !project.provisional_closed });
      if (res?.success && res.data) setProject(res.data);
      else setProject({ ...project, provisional_closed: !project.provisional_closed });
    } catch (e: any) {
      alert(e?.response?.data?.error || e.message);
    } finally { setSavingProvisional(false); }
  };

  const SPICE = '#AF6047';  // Spice Route
  const SUDAN = '#A46F37';  // Sudan Brown
  const TIGER = '#937D64';  // Tiger's Eye
  const PALM = '#B0AF6A';   // Palm
  const AQUA = '#94CCCF';   // Aqua Splash
  const parties = [project.architect_designer, project.developer, project.contractor].filter(Boolean).length;

  return (
    <div className="pd-page">
      <button className="pd-back" onClick={() => navigate(-1)}>← {tr('Indietro')}</button>

      {/* Header */}
      <header className="pd-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            {project.project_code && <span className="pd-chip pd-chip-code">{project.project_code}</span>}
            <span className="pd-chip">#{project.project_number}</span>
            {project.status && <span className={`pd-status ${STATUS_CLASS[project.status] || ''}`}><i />{tr(project.status)}</span>}
            {project.project_development && <span className="pd-chip pd-chip-soft">{tr(project.project_development)}</span>}
          </div>
          <h1 className="pd-title">{project.project_name || tr('Senza titolo')}</h1>
          <p className="pd-subtitle">
            {[project.supplier?.name, project.client?.name, project.country].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <button className="pd-btn pd-btn-primary" onClick={() => navigate(`/projects/${project.id}/edit`)}>{tr('Modifica')}</button>
      </header>

      {/* Key figures */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={{ '--pd-accent': P } as React.CSSProperties}>
          <span>{tr('Valore progetto')}</span>
          <strong>{formatCurrency(project.project_value)}</strong>
          <small>{(project as any).project_value_manual
            ? tr('Valore impostato manualmente')
            : `${tr('Calcolato dalla somma delle offerte')}${offersTotal != null ? ` (${formatCurrency(offersTotal)})` : ''}`}</small>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': PALM } as React.CSSProperties}>
          <span>{tr('Valore totale spedito')}</span>
          <strong>{formatCurrency(project.total_value_shipped)}</strong>
          <small>{(project as any).total_value_shipped_auto ? tr('Calcolato dalle fatture collegate') : tr('Inserito a mano')}</small>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': SUDAN } as React.CSSProperties}>
          <span>{tr('Ordine stimato')}</span>
          <strong>{formatMonthYear(project.estimated_order_date, project.estimated_order_note, project.estimated_order_year_only)}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': AQUA } as React.CSSProperties}>
          <span>{tr('Consegna stimata')}</span>
          <strong>{formatMonthYear(project.estimated_delivery_date, project.estimated_delivery_note, project.estimated_delivery_year_only)}</strong>
        </div>
      </div>

      <div className="pd-grid">
        <Card title={tr('Informazioni di base')} accent={P} icon="◆">
          <div className="pd-fields">
            <Field label={tr('Codice progetto')} value={project.project_code || ''} />
            <Field label={tr('Progetto # (interno)')} value={String(project.project_number || '')} />
            <Field label={tr('Codice registrazione azienda')} value={project.company_registration_code || ''} />
            <Field label={tr('Data registrazione')} value={project.registration_date ? formatDate(project.registration_date) : ''} />
          </div>
        </Card>

        <Card title={tr('Parti coinvolte')} accent={SPICE} icon="●">
          <div className="pd-fields">
            <Field label={tr('Cliente')} value={project.client?.name || ''} />
            <Field label={tr('Fornitore')} value={project.supplier?.name || ''} />
            <Field label={tr('Paese')} value={project.country || ''} />
            {parties === 0 && <Field label={tr('Architetto / Designer')} value="" />}
            {project.architect_designer && <Field label={tr('Architetto / Designer')} value={project.architect_designer} />}
            {project.developer && <Field label={tr('Developer')} value={project.developer} />}
            {project.contractor && <Field label={tr('Impresa')} value={project.contractor} />}
          </div>
        </Card>

        <Card title={tr('Dettagli progetto')} accent={TIGER} icon="■">
          <div className="pd-fields">
            <Field label={tr('Indirizzo progetto')} value={project.project_address || ''} />
            <Field label={tr('Tipo progetto')} value={project.project_type || ''} />
            <Field label={tr('Dettaglio tipo progetto')} value={project.detail_of_project_type || ''} />
            <Field label={tr('Area destinata')} value={project.designated_area || ''} />
          </div>
        </Card>

        <Card title={tr('Stato e sviluppo')} accent={PALM} icon="▲">
          <div className="pd-fields">
            <Field label={tr('Stato')} value={tr(project.status || '')} />
            <Field label={tr('Sviluppo progetto')} value={tr(project.project_development || '')} />
            <Field label={tr('Registrazione progetto')} value={tr(project.project_registration || '')} />
            <Field label={tr('Arrivo stimato')} value={formatMonthYear(project.estimated_arrival_date, project.estimated_arrival_note, project.estimated_arrival_year_only)} />
          </div>
        </Card>

        {provisional.length > 0 && (
          <Card title={tr('Prodotti provvisori')} accent={AQUA} icon="≡" wide>
            <div className={`pd-provisional${project.provisional_closed ? ' closed' : ''}`}>
              {provisional.map((r, i) => (
                <div className="pd-provisional-row" key={i}>
                  <span className="pd-provisional-item">{r.item || '—'}</span>
                  <span className="pd-provisional-qty">{r.quantity || ''}</span>
                </div>
              ))}
            </div>
            <div className="pd-provisional-foot">
              {project.provisional_closed ? (
                <span className="pd-provisional-note">{tr('Lista chiusa: i prodotti definitivi sono nell\'offerta.')}</span>
              ) : hasFinalOffer ? (
                <span className="pd-provisional-note">{tr('C\'è un\'offerta accettata: puoi chiudere la lista dei prodotti provvisori.')}</span>
              ) : (
                <span className="pd-provisional-note">{tr('Si chiude quando l\'offerta definitiva contiene i prodotti.')}</span>
              )}
              <button className="pd-btn pd-btn-sm" onClick={toggleProvisional} disabled={savingProvisional}>
                {project.provisional_closed ? tr('Riapri lista') : tr('Chiudi lista')}
              </button>
            </div>
          </Card>
        )}

        {project.note && (
          <Card title={tr('Note')} accent={SUDAN} icon="✎" wide>
            <p className="pd-note">{project.note}</p>
          </Card>
        )}
      </div>

      {/* Offers */}
      <section className="pd-panel" style={{ '--pd-accent': SPICE } as React.CSSProperties}>
        <div className="pd-panel-head">
          <h2>
            {tr('Offerte ({n})', { n: offers.length })}
            {offersTotal != null && <span className="pd-panel-extra">{tr('Totale offerte:')} <strong>{formatCurrency(offersTotal)}</strong></span>}
          </h2>
          <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => navigate(`/offers/new?projectId=${id}&clientId=${project.client_id}`)}>{tr('+ Nuova offerta')}</button>
        </div>
        {offers.length > 0 ? (
          <div className="pd-list">
            {offers.map((offer: any) => (
              <button key={offer.id} className="pd-row" onClick={() => navigate(`/offers/${offer.id}`)}>
                <div>
                  <strong>{offer.company?.name || tr('Fornitore')} · {new Date(offer.offer_date).toLocaleDateString('it-IT')}</strong>
                  <small>{tr('Stato:')} {offer.status || 'draft'} · {tr('Righe:')} {offer.items?.length || 0}</small>
                </div>
                <span className="pd-row-amount">
                  {offer.total_amount != null ? `${offer.currency || '€'} ${fmtNum(offer.total_amount, { minimumFractionDigits: 2 })}` : '-'}
                  <span className="pd-row-go">{tr('Vedi')} →</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="pd-empty">{tr('Nessuna offerta collegata a questo progetto.')}</p>
        )}
      </section>

      {/* Articles and prices: invoice and offer lines linked to the project */}
      {id && <section className="pd-panel" style={{ '--pd-accent': P } as React.CSSProperties}><ProjectArticlesPanel projectId={id} /></section>}

      {/* Samples */}
      {id && <section className="pd-panel" style={{ '--pd-accent': PALM } as React.CSSProperties}><SamplesPanel projectId={id} /></section>}

      {/* Attachments */}
      <section className="pd-panel" style={{ '--pd-accent': TIGER } as React.CSSProperties}>
        <div className="pd-panel-head">
          <h2>{tr('Allegati ({n})', { n: attachments.length })}</h2>
          <label className="pd-btn pd-btn-primary pd-btn-sm">
            {uploadingAttachment ? tr('Caricamento...') : tr('+ Aggiungi allegato')}
            <input type="file" onChange={handleUploadAttachment} disabled={uploadingAttachment} style={{ display: 'none' }} />
          </label>
        </div>
        {attachments.length > 0 ? (
          <div className="pd-list">
            {attachments.map((att: any) => (
              <div key={att.id} className="pd-row pd-row-static">
                <div>
                  <strong>📎 {att.filename}</strong>
                  <small>{formatBytes(att.file_size)} · {formatDate(att.created_at)}</small>
                </div>
                <div style={{ display: 'flex', gap: '1rem' }}>
                  <button onClick={() => handleDownloadAttachment(att.id)} style={linkStyle}>{tr('Scarica')}</button>
                  <button onClick={() => handleDeleteAttachment(att.id)} style={{ ...linkStyle, color: 'var(--pd-danger)' }}>{tr('Elimina')}</button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="pd-empty">{tr('Nessun allegato.')}</p>
        )}
      </section>

      {/* Movements section (claim-style) */}
      <section className="pd-panel" style={{ '--pd-accent': SUDAN } as React.CSSProperties}>
        <div className="pd-panel-head"><h2>{tr('Movimenti ({n})', { n: movements.length })}</h2></div>

        {/* Add new movement */}
        <div style={{ background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border)', borderRadius: '10px', padding: '1rem', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#666', marginBottom: '0.25rem' }}>{tr('Data')}</label>
              <input type="date" value={newMovDate} onChange={(e) => setNewMovDate(e.target.value)} style={{ padding: '0.5rem', border: '1px solid #ddd', borderRadius: '4px' }} />
            </div>
            <div style={{ flex: 1, minWidth: '200px' }}>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#666', marginBottom: '0.25rem' }}>{tr('Azione / Movimento')}</label>
              <input type="text" value={newMovAction} onChange={(e) => setNewMovAction(e.target.value)} placeholder={tr('Descrivi il movimento...')} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '4px', boxSizing: 'border-box' }} />
            </div>
            <button onClick={handleAddMovement} disabled={savingMovement || !newMovAction.trim()} style={{ padding: '0.5rem 1rem', background: savingMovement || !newMovAction.trim() ? '#aaa' : 'var(--pd-primary)', color: 'white', border: 'none', borderRadius: '4px', cursor: savingMovement || !newMovAction.trim() ? 'not-allowed' : 'pointer', fontSize: '0.85rem' }}>
              {savingMovement ? tr('Salvataggio...') : tr('Aggiungi')}
            </button>
          </div>
        </div>

        {movements.length > 0 ? (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {movements.map((m: any) => (
              <div key={m.id} style={{ background: 'var(--color-bg-tertiary)', border: '1px solid var(--color-border)', borderRadius: '10px', padding: '1rem' }}>
                {editMovId === m.id ? (
                  <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <input type="date" value={editMovDate} onChange={(e) => setEditMovDate(e.target.value)} style={{ padding: '0.5rem', border: '1px solid #ddd', borderRadius: '4px' }} />
                    <input type="text" value={editMovAction} onChange={(e) => setEditMovAction(e.target.value)} style={{ flex: 1, minWidth: '200px', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '4px', boxSizing: 'border-box' }} />
                    <button onClick={handleUpdateMovement} style={{ ...linkStyle, color: '#5F6230' }}>{tr('Salva')}</button>
                    <button onClick={() => setEditMovId(null)} style={{ ...linkStyle, color: '#666' }}>{tr('Annulla')}</button>
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.85rem', color: 'var(--pd-link)' }}>{formatDate(m.date)}</p>
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.95rem', whiteSpace: 'pre-wrap' }}>{m.action}</p>
                        {m.created_by_user && (
                          <p style={{ margin: '0.25rem 0 0', fontSize: '0.7rem', color: '#999' }}>
                            {m.created_by_user.first_name || ''} {m.created_by_user.last_name || ''}
                          </p>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '1rem' }}>
                        <button onClick={() => startEditMovement(m)} style={linkStyle}>{tr('Modifica')}</button>
                        <button onClick={() => handleDeleteMovement(m.id)} style={{ ...linkStyle, color: 'var(--pd-danger)' }}>{tr('Elimina')}</button>
                      </div>
                    </div>

                    {/* Movement attachments */}
                    <div style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid #f0f0f0' }}>
                      {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                        <div style={{ display: 'grid', gap: '0.4rem', marginBottom: '0.5rem' }}>
                          {m.attachments.map((att: any) => (
                            <div key={att.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem' }}>
                              <span style={{ color: '#555' }}>📎 {att.filename} <span style={{ color: '#aaa' }}>({formatBytes(att.file_size)})</span></span>
                              <div style={{ display: 'flex', gap: '0.75rem' }}>
                                <button onClick={() => handleDownloadMovAtt(m.id, att.id)} style={linkStyle}>{tr('Scarica')}</button>
                                <button onClick={() => handleDeleteMovAtt(m.id, att.id)} style={{ ...linkStyle, color: 'var(--pd-danger)' }}>{tr('Elimina')}</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <label style={{ fontSize: '0.8rem', color: 'var(--pd-link)', cursor: 'pointer', fontWeight: 600 }}>
                        {uploadingMovAtt === m.id ? tr('Caricamento...') : tr('+ Allega file')}
                        <input type="file" onChange={(e) => handleUploadMovAtt(m.id, e)} disabled={uploadingMovAtt === m.id} style={{ display: 'none' }} />
                      </label>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="pd-empty">{tr('Nessun movimento registrato.')}</p>
        )}
      </section>

      {id && <ChangeHistory entityType="projects" entityId={id} />}
    </div>
  );
};

export default ProjectDetail;
