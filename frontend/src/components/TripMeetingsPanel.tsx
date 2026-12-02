import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { METADATA_SECTION, decodeMetadata } from '../utils/visitMetadata';
import { openSignedLink } from '../utils/openSignedLink';
import { ChangeHistory } from './ChangeHistory';
import { tr } from '../i18n';
import '../styles/TripMeetings.css';

/**
 * "Incontri" tab of a trip: participants, one meeting per client visited
 * (the visits filed in this trip), the trip's files and its change history.
 */
const fmtDate = (d?: string | null) => {
  const m = d ? String(d).match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};
const fmtSize = (b?: number | null) => b == null ? '' : b < 1024 * 1024 ? `${Math.round(b / 1024)} KB` : `${(b / (1024 * 1024)).toFixed(1)} MB`;
const MEETING: Record<string, string> = { in_person: 'Di persona', call: 'Telefonata', video_call: 'Videochiamata' };

export const TripMeetingsPanel: React.FC<{ trip: { id: string; startDate: string; participants?: string | null }; onEditParticipants: () => void }> = ({ trip, onEditParticipants }) => {
  const navigate = useNavigate();
  const [visits, setVisits] = useState<any[] | null>(null);
  const [files, setFiles] = useState<any[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const loadFiles = () => apiService.getTripAttachments(trip.id).then(r => setFiles(Array.isArray(r.data) ? r.data : [])).catch(() => {});
  useEffect(() => {
    apiService.getTripVisits(trip.id)
      .then(r => setVisits((Array.isArray(r.data) ? r.data : []).sort((a: any, b: any) => String(b.visit_date).localeCompare(String(a.visit_date)))))
      .catch(e => { setError(e?.response?.data?.message || e.message); setVisits([]); });
    loadFiles();
  }, [trip.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setUploading(true); setError('');
    try {
      for (const f of Array.from(list)) await apiService.uploadTripAttachment(trip.id, f);
      await loadFiles();
    } catch (e: any) {
      setError(e?.response?.data?.message || e.message || tr('Caricamento non riuscito'));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const remove = async (attId: string, name: string) => {
    if (!window.confirm(tr('Eliminare il file {name}?', { name }))) return;
    try { await apiService.deleteTripAttachment(trip.id, attId); await loadFiles(); }
    catch (e: any) { setError(e?.response?.data?.message || e.message); }
  };

  return (
    <div className="tm-wrap">
      {error && <div className="tm-error">{error}</div>}

      <section className="tm-card">
        <div className="tm-head">
          <h3>{tr('Partecipanti')}</h3>
          <button className="tm-btn" onClick={onEditParticipants}>{tr('Modifica')}</button>
        </div>
        <p className={trip.participants ? 'tm-text' : 'tm-empty'}>{trip.participants || tr('Nessun partecipante indicato.')}</p>
      </section>

      <section className="tm-card">
        <div className="tm-head">
          <h3>{tr('Incontri del viaggio')}{visits ? ` (${visits.length})` : ''}</h3>
          <button className="tm-btn tm-primary" onClick={() => navigate(`/visits/new?trip=${trip.id}&date=${trip.startDate}&returnTo=${encodeURIComponent(`/trips/${trip.id}`)}`)}>{tr('+ Incontro')}</button>
        </div>
        <p className="tm-hint">{tr('Un incontro per ogni cliente visitato. Ogni incontro compare anche nella scheda del cliente, in Situazione viaggi.')}</p>
        {!visits ? <p className="tm-empty">{tr('Caricamento…')}</p> : visits.length === 0 ? (
          <p className="tm-empty">{tr('Nessun incontro ancora. Gli incontri di persona registrati nelle date del viaggio vengono collegati da soli.')}</p>
        ) : (
          <div className="tm-list">
            {visits.map(v => {
              const reports = (v.reports || []).filter((r: any) => r.section !== METADATA_SECTION);
              const companies = [...new Set(reports.map((r: any) => r.company?.name).filter(Boolean))] as string[];
              const meta = decodeMetadata(v.reports || []);
              const summary = meta?.outcome || reports.map((r: any) => String(r.content || '').replace(/<[^>]+>/g, ' ').trim()).find(Boolean) || '';
              return (
                <div key={v.id} className="tm-row" onClick={() => navigate(`/visits/${v.id}`)}>
                  <div className="tm-date">{fmtDate(v.visit_date)}</div>
                  <div className="tm-main">
                    <div className="tm-title">{v.client?.name || tr('Cliente')}{meta?.location ? <span className="tm-muted"> · {meta.location}</span> : null}</div>
                    <div className="tm-sub">
                      {MEETING[v.meeting_type] ? tr(MEETING[v.meeting_type]) : tr('Incontro')}{companies.length ? ` · ${companies.join(', ')}` : ''}
                      {v.project ? ` · ${tr('Progetto')} ${v.project.project_code || v.project.project_name || ''}` : ''}
                      {v.visited_by_user?.name ? ` · ${v.visited_by_user.name}` : ''}
                    </div>
                    {summary && <div className="tm-summary">{summary.length > 180 ? summary.slice(0, 180) + '…' : summary}</div>}
                    {meta?.nextAction && <div className="tm-next">{tr('Prossima azione:')} {meta.nextAction}</div>}
                  </div>
                  <span className="tm-arrow">›</span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="tm-card">
        <div className="tm-head">
          <h3>{tr('Allegati del viaggio')}</h3>
          <button className="tm-btn" disabled={uploading} onClick={() => fileRef.current?.click()}>{uploading ? tr('Caricamento…') : tr('+ Aggiungi file')}</button>
          <input ref={fileRef} type="file" multiple hidden onChange={e => upload(e.target.files)} />
        </div>
        {files.length === 0 ? <p className="tm-empty">{tr('Nessun file. Puoi allegare programma, biglietti, presentazioni…')}</p> : (
          <div className="tm-files">
            {files.map(f => (
              <div key={f.id} className="tm-file">
                <button className="tm-link" onClick={() => openSignedLink(() => apiService.getTripAttachmentUrl(trip.id, f.id))}>{f.filename}</button>
                <span className="tm-muted">{fmtSize(f.file_size)} · {fmtDate(f.created_at)}{f.uploaded_by ? ` · ${f.uploaded_by}` : ''}</span>
                <button className="tm-link tm-danger" onClick={() => remove(f.id, f.filename)}>{tr('Elimina')}</button>
              </div>
            ))}
          </div>
        )}
      </section>

      <ChangeHistory entityType="trips" entityId={trip.id} />
    </div>
  );
};
