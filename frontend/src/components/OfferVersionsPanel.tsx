import React, { useEffect, useState } from 'react';
import { apiService } from '../services/api';
import { fmtNum } from '../utils/numberFormat';
import { lifecycleLabel } from '../utils/articleLifecycle';
import { tr } from '../i18n';
import { offerItemPriceType, priceTypeName } from '../utils/priceTypes';
import '../styles/Samples.css';
import '../styles/Exclusives.css';
import '../styles/ClientDetail.css';

/**
 * "Versioni inviate" of an offer: each time it is sent, a frozen copy of header
 * and rows is kept. Later changes to the offer, the price list or the general
 * conditions do not touch it; the panel says when the offer changed after the
 * last sending.
 */
const CHANNEL: Record<string, string> = { email: 'Email', pdf: 'PDF', altro: 'Altro' };
const fmtDate = (d?: string | null) => {
  const m = d ? String(d).match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
};
const fmtWhen = (d: string) => {
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, '0');
  return isNaN(x.getTime()) ? '' : `${p(x.getDate())}/${p(x.getMonth() + 1)}/${x.getFullYear()} ${p(x.getHours())}:${p(x.getMinutes())}`;
};
const money = (v: any) => (v == null ? '-' : fmtNum(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const day = (d: any) => (d ? String(d).slice(0, 10) : null);

// What counts as a change for the person who receives the offer
const rowKey = (i: any) => JSON.stringify([i.serie || '', i.articolo || '', i.finitura || '', i.formato || '', i.spessore_mm != null ? Number(i.spessore_mm) : null,
  i.prezzo_unitario != null ? Number(i.prezzo_unitario) : null, i.unita_misura || '', i.quantita != null ? Number(i.quantita) : null,
  i.tipo_offerta || '', !!i.promozionale, i.promo_name || '', day(i.promo_from), day(i.promo_to), day(i.consegna_prevista), i.note || '']);

function differences(current: any, snap: any): string[] {
  if (!snap) return [];
  const out: string[] = [];
  const now = new Map<string, any>((current.items || []).map((i: any) => [i.id, i]));
  const then = new Map<string, any>((snap.items || []).map((i: any) => [i.id, i]));
  let changed = 0, added = 0, removed = 0;
  for (const [rid, i] of now) { const t = then.get(rid); if (!t) added++; else if (rowKey(i) !== rowKey(t)) changed++; }
  for (const rid of then.keys()) if (!now.has(rid)) removed++;
  if (changed) out.push(changed === 1 ? tr('{n} riga modificata', { n: changed }) : tr('{n} righe modificate', { n: changed }));
  if (added) out.push(added === 1 ? tr('{n} riga aggiunta', { n: added }) : tr('{n} righe aggiunte', { n: added }));
  if (removed) out.push(removed === 1 ? tr('{n} riga tolta', { n: removed }) : tr('{n} righe tolte', { n: removed }));
  if (day(current.valid_until) !== snap.valid_until) out.push(tr('validità'));
  if ((current.notes || null) !== (snap.notes || null)) out.push(tr('note'));
  if ((current.currency || 'EUR') !== snap.currency) out.push(tr('valuta'));
  return out;
}

export const OfferVersionsPanel: React.FC<{ offer: any; onRecorded?: () => void }> = ({ offer, onRecorded }) => {
  const [versions, setVersions] = useState<any[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState<{ channel: string; note: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const r = await apiService.getOfferVersions(offer.id);
      setVersions(Array.isArray(r.data) ? r.data : []);
    } catch (e: any) { setError(e?.response?.data?.error || e.message || tr('Errore')); setVersions([]); }
  };
  useEffect(() => { load(); }, [offer.id, offer.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const record = async () => {
    if (!form) return;
    setSaving(true); setError('');
    try {
      await apiService.recordOfferSent(offer.id, { channel: form.channel, note: form.note.trim() || undefined });
      setForm(null); await load(); onRecorded?.();
    } catch (e: any) { setError(e?.response?.data?.error || e.message || tr('Salvataggio non riuscito')); }
    finally { setSaving(false); }
  };

  const last = versions?.[0];
  const diff = last ? differences(offer, last.snapshot) : [];

  return (
    <div className="off-detail-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', gap: '0.75rem', flexWrap: 'wrap' }}>
        <h3 style={{ margin: 0, fontSize: '1.125rem' }}>{tr('Versioni inviate ({n})', { n: versions?.length ?? 0 })}</h3>
        {!form && <button type="button" className="off-btn-new" style={{ fontSize: '0.8125rem', padding: '0.4rem 0.875rem' }}
          onClick={() => setForm({ channel: 'email', note: '' })}>{tr('Registra invio')}</button>}
      </div>
      {error && <div className="smp-error">{error}</div>}

      {form && (
        <div className="smp-form">
          <div className="smp-grid">
            <label>{tr('Inviata tramite')}
              <select value={form.channel} onChange={e => setForm(f => f && ({ ...f, channel: e.target.value }))}>
                <option value="email">Email</option>
                <option value="pdf">PDF</option>
                <option value="altro">{tr('Altro')}</option>
              </select>
            </label>
            <label className="smp-wide">{tr('Nota')}<input value={form.note} placeholder={tr("Es. inviata a Mr Kim, in copia l'ufficio acquisti")} onChange={e => setForm(f => f && ({ ...f, note: e.target.value }))} /></label>
          </div>
          <div className="smp-muted" style={{ fontSize: '0.78rem', margin: '0.5rem 0' }}>
            {tr("Si salva una copia dell'offerta com'è adesso (righe, prezzi, validità e note).")}{offer.status === 'draft' ? ' ' + tr('Lo stato passa da Bozza a Inviata.') : ''}
          </div>
          <div className="smp-actions">
            <button className="smp-btn smp-primary" disabled={saving} onClick={record}>{saving ? tr('Salvataggio…') : tr('Salva versione')}</button>
            <button className="smp-btn" onClick={() => setForm(null)}>{tr('Annulla')}</button>
          </div>
        </div>
      )}

      {last && diff.length > 0 && (
        <div style={{ background: 'rgba(196,140,40,0.10)', color: '#8a6214', borderRadius: 8, padding: '0.55rem 0.8rem', fontSize: '0.82rem', marginBottom: '0.6rem' }}>
          {tr("Modificata dopo l'invio della versione {v} ({when}): {diff}.", { v: last.version_number, when: fmtWhen(last.sent_at), diff: diff.join(', ') })}
        </div>
      )}

      {versions === null ? <div className="smp-empty">{tr('Caricamento…')}</div> : versions.length === 0 ? (
        <div className="smp-empty">{tr('Nessun invio registrato. Quando mandi l\'offerta al cliente, usa "Registra invio" per conservarne una copia.')}</div>
      ) : (
        <div className="ex-series">
          {versions.map(v => {
            const s = v.snapshot || {};
            return (
              <div key={v.id} className="gc-row">
                <div className="gc-top" onClick={() => setOpen(o => (o === v.id ? null : v.id))}>
                  <span className="gc-caret">{open === v.id ? '▾' : '▸'}</span>
                  <div className="ex-series-main">
                    <strong>{tr('Versione {n}', { n: v.version_number })}</strong>
                    <span className="smp-muted">
                      {fmtWhen(v.sent_at)} · {(CHANNEL[v.channel] && tr(CHANNEL[v.channel])) || v.channel}{v.sent_by_name ? ` · ${v.sent_by_name}` : ''}{v.note ? ` · ${v.note}` : ''}
                    </span>
                  </div>
                  <strong style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{s.currency || 'EUR'} {money(s.total_amount)}</strong>
                </div>
                {open === v.id && (
                  <div className="gc-body">
                    <div className="smp-muted" style={{ fontSize: '0.8rem', marginBottom: '0.4rem' }}>
                      {[s.client, s.company, s.offer_date ? tr('del {d}', { d: fmtDate(s.offer_date) }) : '', s.valid_until ? tr('valida fino al {d}', { d: fmtDate(s.valid_until) }) : '', s.project ? tr('progetto {p}', { p: s.project }) : ''].filter(Boolean).join(' · ')}
                    </div>
                    <div className="cs-lines">
                      <table>
                        <thead><tr><th>{tr('Articolo')}</th><th>{tr('Formato')}</th><th>{tr('Prezzo')}</th><th className="num">{tr('Q.tà')}</th><th className="num">{tr('Prezzo unit.')}</th><th className="num">{tr('Totale')}</th></tr></thead>
                        <tbody>{(s.items || []).map((i: any) => (
                          <tr key={i.id}>
                            <td>{[i.serie, i.articolo, i.finitura].filter(Boolean).join(' ') || i.article_code || '-'}{lifecycleLabel(i) ? <span className="smp-muted"> · {lifecycleLabel(i)}</span> : null}</td>
                            <td>{[i.formato, i.spessore_mm ? `${i.spessore_mm} mm` : ''].filter(Boolean).join(' · ') || '-'}</td>
                            <td>{priceTypeName(offerItemPriceType(i))}{i.promozionale && i.promo_name ? `: ${i.promo_name}` : ''}</td>
                            <td className="num">{i.quantita != null ? fmtNum(i.quantita) : '-'} {i.unita_misura || ''}</td>
                            <td className="num">{money(i.prezzo_unitario)}</td>
                            <td className="num">{money(i.total_amount)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                    {s.notes && <div className="gc-content" style={{ marginTop: '0.5rem' }}>{s.notes}</div>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
