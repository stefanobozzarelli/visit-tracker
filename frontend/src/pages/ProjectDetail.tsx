import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { Project } from '../types';
import { fmtNum, itNumberFormat } from '../utils/numberFormat';
import { SamplesPanel } from '../components/SamplesPanel';
import { ProjectArticlesPanel } from '../components/ProjectArticlesPanel';
import { ChangeHistory } from '../components/ChangeHistory';
import { tr } from '../i18n';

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

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div style={{ marginBottom: '2rem' }}>
    <h3 style={{ fontSize: '1.1rem', fontWeight: '600', marginBottom: '1rem', marginTop: 0, borderBottom: '2px solid #007bff', paddingBottom: '0.5rem' }}>{title}</h3>
    {children}
  </div>
);

const Field: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div>
    <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{label}</label>
    <p style={{ margin: 0, fontSize: '1rem' }}>{value || '-'}</p>
  </div>
);

export const ProjectDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<Project | null>(null);
  const [offers, setOffers] = useState<any[]>([]);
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

  const linkStyle: React.CSSProperties = { color: '#007bff', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, background: 'none', border: 'none', padding: 0 };

  return (
    <div style={{ padding: '2rem', maxWidth: '1200px', margin: '0 auto' }}>
      <button onClick={() => navigate(-1)} style={{ marginBottom: '1rem', padding: '0.5rem 1rem', background: '#f0f0f0', border: '1px solid #ddd', borderRadius: '4px', cursor: 'pointer' }}>
        ← {tr('Indietro')}
      </button>

      <h1 style={{ marginBottom: '1.5rem' }}>{tr('Dettagli progetto')} - {project.project_name || tr('Senza titolo')}</h1>

      <div style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '2rem', marginBottom: '2rem' }}>
        {/* Basic Information */}
        <Section title={tr('Informazioni di base')}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '2rem' }}>
            <Field label={tr('Codice progetto')} value={project.project_code || ''} />
            <Field label={tr('Progetto # (interno)')} value={String(project.project_number || '')} />
            <Field label={tr('Codice registrazione azienda')} value={project.company_registration_code || ''} />
            <Field label={tr('Stato')} value={tr(project.status || '')} />
            <Field label={tr('Data registrazione')} value={formatDate(project.registration_date)} />
          </div>
        </Section>

        {/* Parties */}
        <Section title={tr('Parti coinvolte')}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
            <Field label={tr('Cliente')} value={project.client?.name || ''} />
            <Field label={tr('Fornitore')} value={project.supplier?.name || ''} />
            <Field label={tr('Paese')} value={project.country || ''} />
            <Field label={tr('Architetto / Designer')} value={project.architect_designer || ''} />
            <Field label={tr('Developer')} value={project.developer || ''} />
            <Field label={tr('Impresa')} value={project.contractor || ''} />
          </div>
        </Section>

        {/* Project Details */}
        <Section title={tr('Dettagli progetto')}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem', marginBottom: '2rem' }}>
            <Field label={tr('Indirizzo progetto')} value={project.project_address || ''} />
            <Field label={tr('Tipo progetto')} value={project.project_type || ''} />
            <Field label={tr('Dettaglio tipo progetto')} value={project.detail_of_project_type || ''} />
            <Field label={tr('Area destinata')} value={project.designated_area || ''} />
          </div>
        </Section>

        {/* Items & Quantities */}
        {(project.item || project.quantity) && (
          <Section title={tr('Articoli e quantità')}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
              <Field label={tr('Articolo')} value={project.item || ''} />
              <Field label={tr('Quantità')} value={project.quantity || ''} />
            </div>
          </Section>
        )}

        {/* Project Development & Registration */}
        <Section title={tr('Stato e sviluppo')}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
            <Field label={tr('Sviluppo progetto')} value={tr(project.project_development || '')} />
            <Field label={tr('Registrazione progetto')} value={tr(project.project_registration || '')} />
          </div>
        </Section>

        {/* Dates */}
        <Section title={tr('Date importanti')}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '2rem' }}>
            <Field label={tr('Ordine stimato')} value={formatMonthYear(project.estimated_order_date, project.estimated_order_note, project.estimated_order_year_only)} />
            <Field label={tr('Consegna stimata')} value={formatMonthYear(project.estimated_delivery_date, project.estimated_delivery_note, project.estimated_delivery_year_only)} />
            <Field label={tr('Arrivo stimato')} value={formatMonthYear(project.estimated_arrival_date, project.estimated_arrival_note, project.estimated_arrival_year_only)} />
          </div>
        </Section>

        {/* Financial Information */}
        <Section title={tr('Informazioni economiche')}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.875rem', fontWeight: '600', color: '#666', marginBottom: '0.5rem' }}>{tr('Valore progetto')}</label>
              <p style={{ margin: 0, fontSize: '1rem' }}>{formatCurrency(project.project_value)}</p>
              <p style={{ margin: '0.25rem 0 0', fontSize: '0.75rem', color: '#999' }}>
                {(project as any).project_value_manual
                  ? tr('Valore impostato manualmente')
                  : `${tr('Calcolato dalla somma delle offerte')}${offersTotal != null ? ` (${formatCurrency(offersTotal)})` : ''}`}
              </p>
            </div>
            <Field label={tr('Valore totale spedito')} value={formatCurrency(project.total_value_shipped)} />
          </div>
        </Section>

        {/* Notes */}
        {project.note && (
          <Section title={tr('Note')}>
            <p style={{ margin: 0, fontSize: '1rem', whiteSpace: 'pre-wrap', color: '#555' }}>{project.note}</p>
          </Section>
        )}

        <div style={{ marginTop: '2rem', paddingTop: '2rem', borderTop: '1px solid #e0e0e0' }}>
          <button
            onClick={() => navigate(`/projects/${project.id}/edit`)}
            style={{ padding: '0.6rem 1.2rem', background: '#007bff', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '1rem' }}
          >
            {tr('Modifica')}
          </button>
        </div>
      </div>

      {/* Offers section */}
      <div style={{ marginBottom: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ margin: 0 }}>
            {tr('Offerte ({n})', { n: offers.length })}
            {offersTotal != null && (
              <span style={{ fontSize: '0.9rem', fontWeight: 400, color: '#666', marginLeft: '0.75rem' }}>
                {tr('Totale offerte:')} <strong>{formatCurrency(offersTotal)}</strong>
              </span>
            )}
          </h2>
          <button
            onClick={() => navigate(`/offers/new?projectId=${id}&clientId=${project.client_id}`)}
            style={{ padding: '0.4rem 0.8rem', background: '#007bff', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.85rem', whiteSpace: 'nowrap' }}
          >
            {tr('+ Nuova offerta')}
          </button>
        </div>
        {offers.length > 0 ? (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {offers.map((offer: any) => (
              <div
                key={offer.id}
                style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '1rem', cursor: 'pointer', transition: 'box-shadow 0.2s' }}
                onClick={() => navigate(`/offers/${offer.id}`)}
                onMouseEnter={(e) => (e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)')}
                onMouseLeave={(e) => (e.currentTarget.style.boxShadow = 'none')}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <p style={{ margin: 0, fontWeight: '600', fontSize: '0.9rem' }}>
                      {offer.company?.name || tr('Fornitore')} - {new Date(offer.offer_date).toLocaleDateString('it-IT')}
                    </p>
                    <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: '#666' }}>
                      {tr('Stato:')} {offer.status || 'draft'} | {tr('Righe:')} {offer.items?.length || 0}
                    </p>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{ fontWeight: 'bold', color: '#007aff' }}>
                      {offer.total_amount != null ? `${offer.currency || '€'} ${fmtNum(offer.total_amount, { minimumFractionDigits: 2 })}` : '-'}
                    </span>
                    <span style={{ fontSize: '0.8rem', color: '#007bff', fontWeight: '600' }}>{tr('Vedi')} →</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ color: '#888', fontSize: '0.875rem' }}>{tr('Nessuna offerta collegata a questo progetto.')}</p>
        )}
      </div>

      {/* Articles and prices: invoice and offer lines linked to the project */}
      {id && <ProjectArticlesPanel projectId={id} />}

      {/* Samples section */}
      {id && <SamplesPanel projectId={id} />}

      {id && <ChangeHistory entityType="projects" entityId={id} />}

      {/* Attachments section */}
      <div style={{ marginBottom: '2rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h2 style={{ margin: 0 }}>{tr('Allegati ({n})', { n: attachments.length })}</h2>
          <label style={{ padding: '0.4rem 0.8rem', background: '#007bff', color: 'white', borderRadius: '4px', cursor: 'pointer', fontSize: '0.85rem', whiteSpace: 'nowrap' }}>
            {uploadingAttachment ? tr('Caricamento...') : tr('+ Aggiungi allegato')}
            <input type="file" onChange={handleUploadAttachment} disabled={uploadingAttachment} style={{ display: 'none' }} />
          </label>
        </div>
        {attachments.length > 0 ? (
          <div style={{ display: 'grid', gap: '0.5rem' }}>
            {attachments.map((att: any) => (
              <div key={att.id} style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '0.75rem 1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <p style={{ margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>{att.filename}</p>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.75rem', color: '#999' }}>
                    {formatBytes(att.file_size)} · {formatDate(att.created_at)}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '1rem' }}>
                  <button onClick={() => handleDownloadAttachment(att.id)} style={linkStyle}>{tr('Scarica')}</button>
                  <button onClick={() => handleDeleteAttachment(att.id)} style={{ ...linkStyle, color: '#dc3545' }}>{tr('Elimina')}</button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ color: '#888', fontSize: '0.875rem' }}>{tr('Nessun allegato.')}</p>
        )}
      </div>

      {/* Movements section (claim-style) */}
      <div style={{ marginBottom: '2rem' }}>
        <h2 style={{ margin: '0 0 1rem' }}>{tr('Movimenti ({n})', { n: movements.length })}</h2>

        {/* Add new movement */}
        <div style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '1rem', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#666', marginBottom: '0.25rem' }}>{tr('Data')}</label>
              <input type="date" value={newMovDate} onChange={(e) => setNewMovDate(e.target.value)} style={{ padding: '0.5rem', border: '1px solid #ddd', borderRadius: '4px' }} />
            </div>
            <div style={{ flex: 1, minWidth: '200px' }}>
              <label style={{ display: 'block', fontSize: '0.75rem', fontWeight: 600, color: '#666', marginBottom: '0.25rem' }}>{tr('Azione / Movimento')}</label>
              <input type="text" value={newMovAction} onChange={(e) => setNewMovAction(e.target.value)} placeholder={tr('Descrivi il movimento...')} style={{ width: '100%', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '4px', boxSizing: 'border-box' }} />
            </div>
            <button onClick={handleAddMovement} disabled={savingMovement || !newMovAction.trim()} style={{ padding: '0.5rem 1rem', background: savingMovement || !newMovAction.trim() ? '#aaa' : '#007bff', color: 'white', border: 'none', borderRadius: '4px', cursor: savingMovement || !newMovAction.trim() ? 'not-allowed' : 'pointer', fontSize: '0.85rem' }}>
              {savingMovement ? tr('Salvataggio...') : tr('Aggiungi')}
            </button>
          </div>
        </div>

        {movements.length > 0 ? (
          <div style={{ display: 'grid', gap: '0.75rem' }}>
            {movements.map((m: any) => (
              <div key={m.id} style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '1rem' }}>
                {editMovId === m.id ? (
                  <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <input type="date" value={editMovDate} onChange={(e) => setEditMovDate(e.target.value)} style={{ padding: '0.5rem', border: '1px solid #ddd', borderRadius: '4px' }} />
                    <input type="text" value={editMovAction} onChange={(e) => setEditMovAction(e.target.value)} style={{ flex: 1, minWidth: '200px', padding: '0.5rem', border: '1px solid #ddd', borderRadius: '4px', boxSizing: 'border-box' }} />
                    <button onClick={handleUpdateMovement} style={{ ...linkStyle, color: '#28a745' }}>{tr('Salva')}</button>
                    <button onClick={() => setEditMovId(null)} style={{ ...linkStyle, color: '#666' }}>{tr('Annulla')}</button>
                  </div>
                ) : (
                  <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <p style={{ margin: 0, fontWeight: 600, fontSize: '0.85rem', color: '#007bff' }}>{formatDate(m.date)}</p>
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.95rem', whiteSpace: 'pre-wrap' }}>{m.action}</p>
                        {m.created_by_user && (
                          <p style={{ margin: '0.25rem 0 0', fontSize: '0.7rem', color: '#999' }}>
                            {m.created_by_user.first_name || ''} {m.created_by_user.last_name || ''}
                          </p>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: '1rem' }}>
                        <button onClick={() => startEditMovement(m)} style={linkStyle}>{tr('Modifica')}</button>
                        <button onClick={() => handleDeleteMovement(m.id)} style={{ ...linkStyle, color: '#dc3545' }}>{tr('Elimina')}</button>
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
                                <button onClick={() => handleDeleteMovAtt(m.id, att.id)} style={{ ...linkStyle, color: '#dc3545' }}>{tr('Elimina')}</button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      <label style={{ fontSize: '0.8rem', color: '#007bff', cursor: 'pointer', fontWeight: 600 }}>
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
          <p style={{ color: '#888', fontSize: '0.875rem' }}>{tr('Nessun movimento registrato.')}</p>
        )}
      </div>
    </div>
  );
};

export default ProjectDetail;
