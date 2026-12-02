import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiService } from '../services/api';
import '../styles/ChangeHistory.css';

/**
 * "Storico modifiche": who changed a record and when. Shows the history of one
 * record (entityType + entityId) or of everything linked to a client (clientId).
 * Closed by default; changes made by the same person on the same record within
 * a few minutes are shown as one line (e.g. the trip autosave).
 */
type Props = { entityType: string; entityId: string; clientId?: undefined } | { clientId: string; entityType?: undefined; entityId?: undefined };

const ENTITY: Record<string, string> = {
  clients: 'cliente', visits: 'incontro', projects: 'progetto', offers: 'offerta', samples: 'campione',
  trips: 'viaggio', orders: 'ordine', claims: 'reclamo', opportunities: 'opportunità', invoices: 'fattura',
  articles: 'articolo', 'customer-prices': 'prezzi cliente', companies: 'azienda', todos: 'attività',
  showrooms: 'showroom', 'company-visits': 'incontro azienda', terms: 'condizioni commerciali',
};
const SUB: Record<string, string> = {
  reports: 'un report', attachments: 'un allegato', upload: 'un allegato', contacts: 'un contatto', items: 'una riga',
  movements: 'un movimento', advances: 'un avanzamento', delivery: 'la consegna del report', referrals: 'una segnalazione',
  albums: 'un album', photos: 'una foto', notes: 'una nota', 'business-card': 'un biglietto da visita',
  companies: "l'esclusiva con un'azienda", series: 'una serie in esclusiva', conditions: 'le condizioni generali', versions: 'una versione inviata',
};
const FIELD: Record<string, string> = {
  status: 'stato', notes: 'note', note: 'note', name: 'nome', visit_date: 'data', meeting_type: 'tipo incontro',
  preparation: 'preparazione', participants: 'partecipanti', trip_id: 'viaggio', project_id: 'progetto',
  client_id: 'cliente', company_id: 'azienda', supplier_id: 'azienda', content: 'testo', section: 'sezione',
  description: 'descrizione', quantity: 'quantità', sent_date: 'data invio', requested_date: 'data richiesta',
  startDate: 'data inizio', endDate: 'data fine', destination: 'destinazione', days: 'programma', hotels: 'hotel',
  project_name: 'nome progetto', offer_date: 'data offerta', valid_until: 'validità', items: 'righe', file: 'file',
  email: 'email', phone: 'telefono', address: 'indirizzo', country: 'nazione', city: 'città',
  exclusivity: 'esclusiva', territory: 'territorio', valid_from: 'valida dal', valid_to: 'valida fino al',
  series: 'serie', decision: 'decisione', title: 'titolo',
};
const ENTITY_LINK: Record<string, string> = { visits: '/visits/', projects: '/projects/', offers: '/offers/', trips: '/trips/' };

const fmtWhen = (d: string) => {
  const x = new Date(d);
  if (isNaN(x.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(x.getDate())}/${p(x.getMonth() + 1)}/${x.getFullYear()} ${p(x.getHours())}:${p(x.getMinutes())}`;
};

function describe(r: any, withEntity: boolean): { text: string; fields: string[] } {
  const ent = ENTITY[r.entity_type] || r.entity_type;
  const sub = r.sub_path ? String(r.sub_path).split('/').filter(Boolean).pop() || '' : '';
  const isEdit = r.method === 'PUT' || r.method === 'PATCH';
  const verb = r.method === 'POST' ? (sub ? 'ha aggiunto' : 'ha creato') : r.method === 'DELETE' ? 'ha eliminato' : 'ha modificato';
  const text = sub
    ? `${verb} ${SUB[sub] || sub.replace(/[-_]/g, ' ')}${withEntity ? ` (${ent})` : ''}`
    : `${verb}${withEntity || !isEdit ? ` ${ent}` : ''}`;
  const fields = r.method === 'DELETE' ? [] : (Array.isArray(r.fields) ? r.fields : []).map((f: string) => FIELD[f] || f.replace(/_/g, ' '));
  return { text, fields };
}

export const ChangeHistory: React.FC<Props> = (props) => {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const key = props.clientId ? `c:${props.clientId}` : `${props.entityType}:${props.entityId}`;

  useEffect(() => {
    let alive = true;
    setRows(null); setError('');
    (async () => {
      try {
        const r = await apiService.getChanges(props.clientId
          ? { client_id: props.clientId, limit: 300 }
          : { entity_type: props.entityType, entity_id: props.entityId, limit: 300 });
        if (alive) setRows(r.success && Array.isArray(r.data) ? r.data : []);
      } catch (e: any) {
        if (alive) { setError(e?.response?.data?.error || e.message || 'Errore'); setRows([]); }
      }
    })();
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Same person, same record, same kind of change within 10 minutes: one line
  const grouped = useMemo(() => {
    const out: any[] = [];
    for (const r of rows || []) {
      const last = out[out.length - 1];
      if (last && last.user_id === r.user_id && last.entity_type === r.entity_type && last.entity_id === r.entity_id
        && last.method === r.method && last.sub_path === r.sub_path && r.method !== 'POST'
        && Math.abs(new Date(last.first).getTime() - new Date(r.created_at).getTime()) < 10 * 60 * 1000) {
        last.count += 1;
        last.fields = [...new Set([...last.fields, ...(r.fields || [])])];
        last.first = r.created_at;
      } else out.push({ ...r, fields: [...(r.fields || [])], count: 1, first: r.created_at });
    }
    return out;
  }, [rows]);

  const withEntity = !!props.clientId;
  const last = rows && rows[0];

  return (
    <div className="chg-panel">
      <button type="button" className="chg-toggle" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        <span className="chg-caret">{open ? '▾' : '▸'}</span>
        <span className="chg-title">Storico modifiche</span>
        {last && <span className="chg-last">Ultima modifica: {last.user_name || 'utente'}, {fmtWhen(last.created_at)}</span>}
      </button>
      {open && (
        <div className="chg-body">
          {error && <div className="chg-error">{error}</div>}
          {!rows ? <div className="chg-empty">Caricamento…</div> : grouped.length === 0 ? (
            <div className="chg-empty">Nessuna modifica registrata. Lo storico parte da questo aggiornamento: le modifiche precedenti non sono state salvate.</div>
          ) : (
            <ul className="chg-list">
              {grouped.map(r => {
                const d = describe(r, withEntity);
                const link = withEntity && r.entity_id && ENTITY_LINK[r.entity_type] && r.method !== 'DELETE'
                  ? `${ENTITY_LINK[r.entity_type]}${r.entity_id}` : null;
                return (
                  <li key={r.id} className="chg-row">
                    <span className="chg-when">{fmtWhen(r.created_at)}</span>
                    <span className="chg-what">
                      <strong>{r.user_name || 'Utente'}</strong> {link ? <Link to={link}>{d.text}</Link> : d.text}
                      {d.fields.length > 0 && <span className="chg-fields"> · {d.fields.slice(0, 8).join(', ')}{d.fields.length > 8 ? '…' : ''}</span>}
                      {r.count > 1 && <span className="chg-count"> ({r.count} salvataggi)</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
