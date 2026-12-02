import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiService, FIELD_LABELS as FIELD } from '../services/api';
import { tr } from '../i18n';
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
const ENTITY_LINK: Record<string, string> = { visits: '/visits/', projects: '/projects/', offers: '/offers/', trips: '/trips/' };

const fmtWhen = (d: string) => {
  const x = new Date(d);
  if (isNaN(x.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(x.getDate())}/${p(x.getMonth() + 1)}/${x.getFullYear()} ${p(x.getHours())}:${p(x.getMinutes())}`;
};

function describe(r: any, withEntity: boolean): { text: string; fields: string[] } {
  const ent = ENTITY[r.entity_type] ? tr(ENTITY[r.entity_type]) : r.entity_type;
  const sub = r.sub_path ? String(r.sub_path).split('/').filter(Boolean).pop() || '' : '';
  const isEdit = r.method === 'PUT' || r.method === 'PATCH';
  const verb = r.method === 'POST' ? (sub ? tr('ha aggiunto') : tr('ha creato')) : r.method === 'DELETE' ? tr('ha eliminato') : tr('ha modificato');
  const text = sub
    ? `${verb} ${SUB[sub] ? tr(SUB[sub]) : sub.replace(/[-_]/g, ' ')}${withEntity ? ` (${ent})` : ''}`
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
        if (alive) { setError(e?.response?.data?.error || e.message || tr('Errore')); setRows([]); }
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
        <span className="chg-title">{tr('Storico modifiche')}</span>
        {last && <span className="chg-last">{tr('Ultima modifica: {name}, {when}', { name: last.user_name || tr('utente'), when: fmtWhen(last.created_at) })}</span>}
      </button>
      {open && (
        <div className="chg-body">
          {error && <div className="chg-error">{error}</div>}
          {!rows ? <div className="chg-empty">{tr('Caricamento…')}</div> : grouped.length === 0 ? (
            <div className="chg-empty">{tr('Nessuna modifica registrata. Lo storico parte da questo aggiornamento: le modifiche precedenti non sono state salvate.')}</div>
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
                      <strong>{r.user_name || tr('Utente')}</strong> {link ? <Link to={link}>{d.text}</Link> : d.text}
                      {d.fields.length > 0 && <span className="chg-fields"> · {d.fields.slice(0, 8).join(', ')}{d.fields.length > 8 ? '…' : ''}</span>}
                      {r.count > 1 && <span className="chg-count"> ({tr('{n} salvataggi', { n: r.count })})</span>}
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
