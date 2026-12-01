import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiService } from '../services/api';
import { fmtNum } from '../utils/numberFormat';
import { KIND_LABELS, NOTE_KIND_LABELS, fmtPrice, fmtDate, totalQty, SourceBadge } from './customerPriceShared';
import '../styles/CustomerPrices.css';

/* ========================================
   PREZZI CLIENTI — the card of one client, the same for every client:
   Acquistato · Listini netti · Offerte · Note
   ======================================== */

type Tab = 'purchase' | 'net_price' | 'offer' | 'notes' | 'imports';

interface Card {
  client: { id: string; name: string; country: string; city: string | null };
  items: any[];
  notes: any[];
  imports: any[];
  invoice_purchases: any[];
  invoice_start: string;
  can_edit: boolean;
}

const supplierOf = (r: any) => r.company_name || r.supplier_name || 'Senza fornitore';

function groupBySupplier<T>(rows: T[], key: (r: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(r);
  }
  return [...map.entries()].sort((a, b) => (a[0] === 'Senza fornitore' ? 1 : b[0] === 'Senza fornitore' ? -1 : a[0].localeCompare(b[0])));
}

const matches = (r: any, words: string[]) => {
  if (!words.length) return true;
  const t = [r.company_name, r.supplier_name, r.series, r.article, r.article_code, r.description, r.finish, r.size, r.thickness, r.project_name, r.notes]
    .filter(Boolean).join(' ').toLowerCase();
  return words.every(w => t.includes(w));
};

export const CustomerPriceCard: React.FC = () => {
  const { clientId } = useParams<{ clientId: string }>();
  const navigate = useNavigate();
  const [card, setCard] = useState<Card | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('purchase');
  const [filter, setFilter] = useState('');
  const [supplier, setSupplier] = useState('');
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<any | null>(null);       // row being edited / created
  const [editingNote, setEditingNote] = useState<any | null>(null);
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(() => {
    if (!clientId) return;
    apiService.getCustomerPriceCard(clientId)
      .then(r => r.success ? setCard(r.data) : setError(r.error || 'Errore'))
      .catch(e => setError(e?.response?.data?.error || 'Impossibile caricare la scheda'));
  }, [clientId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    apiService.getCompanies()
      .then(r => r.success && setCompanies((r.data || []).map((c: any) => ({ id: c.id, name: c.name })).sort((a: any, b: any) => a.name.localeCompare(b.name))))
      .catch(() => {});
  }, []);

  const words = useMemo(() => filter.toLowerCase().replace(/\s*[x×*]\s*(?=\d)/g, 'x').split(/\s+/).filter(Boolean), [filter]);

  // Invoice purchases (from 2027) shown in the same table as the Excel history
  const purchases = useMemo(() => {
    if (!card) return [];
    const excel = card.items.filter(i => i.kind === 'purchase');
    const inv = card.invoice_purchases.map(g => ({
      id: `inv:${g.key}`, kind: 'invoice', company_name: g.company_name, series: null, article: g.description,
      article_code: g.article_code, finish: null, size: null, thickness: null, price: g.price, min_price: g.min_price,
      max_price: g.max_price, unit: g.unit, date: g.date, quantities: g.quantities, history: g.history,
    }));
    return [...inv, ...excel];
  }, [card]);

  const byKind = useMemo(() => ({
    purchase: purchases,
    net_price: (card?.items || []).filter(i => i.kind === 'net_price'),
    offer: (card?.items || []).filter(i => i.kind === 'offer'),
  }), [card, purchases]);

  const suppliers = useMemo(() => {
    const s = new Set<string>();
    [...byKind.purchase, ...byKind.net_price, ...byKind.offer].forEach(r => s.add(supplierOf(r)));
    return [...s].sort();
  }, [byKind]);

  const visible = (rows: any[]) => rows.filter(r => (!supplier || supplierOf(r) === supplier) && matches(r, words));

  const years = useMemo(() => {
    const y = new Set<string>();
    purchases.forEach(r => Object.keys(r.quantities || {}).forEach(k => y.add(k)));
    return [...y].sort();
  }, [purchases]);

  const kpi = useMemo(() => {
    const lastDate = purchases.map(r => r.date).filter(Boolean).sort().pop() || null;
    const thisYear = years.length ? years[years.length - 1] : null;
    const qtyYear = thisYear ? purchases.reduce((a, r) => a + (Number(r.quantities?.[thisYear]) || 0), 0) : 0;
    const priced = purchases.filter(r => r.price != null);
    const avg = priced.length ? priced.reduce((a, r) => a + Number(r.price), 0) / priced.length : null;
    return { lastDate, thisYear, qtyYear, avg };
  }, [purchases, years]);

  const flash = (m: string) => { setMessage(m); setTimeout(() => setMessage(''), 4000); };

  const removeItem = async (r: any) => {
    if (!window.confirm(`Eliminare la riga ${[r.series, r.article, r.size].filter(Boolean).join(' ')}?`)) return;
    await apiService.deleteCustomerPriceItem(r.id);
    load();
  };
  const removeNote = async (n: any) => {
    if (!window.confirm(`Eliminare la nota "${n.title}"?`)) return;
    await apiService.deleteCustomerPriceNote(n.id);
    load();
  };
  const removeImport = async (imp: any) => {
    if (!window.confirm(`Eliminare tutte le righe e le note importate da "${imp.filename}"?`)) return;
    await apiService.deleteCustomerPriceImport(imp.id);
    load();
  };

  if (error) return <div className="cp-page"><button className="cp-back" onClick={() => navigate('/prezzi-clienti')}>‹ Prezzi clienti</button><div className="cp-alert">{error}</div></div>;
  if (!card) return <div className="cp-page"><div className="cp-empty">Caricamento…</div></div>;

  const canEdit = card.can_edit;
  const tabs: { key: Tab; label: string; n: number }[] = [
    { key: 'purchase', label: 'Acquistato', n: byKind.purchase.length },
    { key: 'net_price', label: 'Listini netti', n: byKind.net_price.length },
    { key: 'offer', label: 'Offerte', n: byKind.offer.length },
    { key: 'notes', label: 'Quotazioni e note', n: card.notes.length },
    ...(canEdit ? [{ key: 'imports' as Tab, label: 'File caricati', n: card.imports.length }] : []),
  ];

  return (
    <div className="cp-page">
      <button className="cp-back" onClick={() => navigate(-1)}>‹ Indietro</button>
      <header className="cp-card-head">
        <div className="cp-client-top">
          <span className="cp-avatar cp-avatar-lg">{card.client.name.slice(0, 2).toUpperCase()}</span>
          <div className="cp-client-name">
            <h1 className="cp-title">{card.client.name}</h1>
            <span>{[card.client.city, card.client.country].filter(Boolean).join(', ')} · <button className="cp-linkbtn" onClick={() => navigate(`/clients/${card.client.id}`)}>scheda cliente</button></span>
          </div>
        </div>
        {canEdit && (
          <div className="cp-head-actions">
            <button className="cp-btn" onClick={() => setImporting(true)}>Carica Excel</button>
            <button className="cp-btn cp-btn-primary" onClick={() => setEditing({ kind: tab === 'net_price' || tab === 'offer' ? tab : 'purchase', unit: 'm2' })}>+ Aggiungi riga</button>
          </div>
        )}
      </header>

      <div className="cp-stats">
        <div className="cp-stat"><span>Articoli acquistati</span><strong>{fmtNum(byKind.purchase.length)}</strong></div>
        <div className="cp-stat"><span>Fornitori</span><strong>{fmtNum(suppliers.length)}</strong></div>
        <div className="cp-stat"><span>Ultima spedizione</span><strong>{fmtDate(kpi.lastDate)}</strong></div>
        <div className="cp-stat"><span>{kpi.thisYear ? `Quantità ${kpi.thisYear}` : 'Quantità'}</span><strong>{kpi.thisYear ? `${fmtNum(kpi.qtyYear)} m²` : '—'}</strong></div>
        <div className="cp-stat"><span>Prezzo medio pagato</span><strong>{fmtPrice(kpi.avg)}</strong></div>
      </div>

      {message && <div className="cp-ok">{message}</div>}

      <nav className="cp-tabs">
        {tabs.map(t => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
            {t.label}<span>{t.n}</span>
          </button>
        ))}
      </nav>

      {tab !== 'notes' && tab !== 'imports' && (
        <div className="cp-toolbar">
          <input className="cp-input cp-grow" placeholder="Filtra: serie, colore, formato…" value={filter} onChange={e => setFilter(e.target.value)} />
          <div className="cp-chips">
            <button className={`cp-chip cp-chip-btn ${!supplier ? 'active' : ''}`} onClick={() => setSupplier('')}>Tutti</button>
            {suppliers.map(s => <button key={s} className={`cp-chip cp-chip-btn ${supplier === s ? 'active' : ''}`} onClick={() => setSupplier(supplier === s ? '' : s)}>{s}</button>)}
          </div>
        </div>
      )}

      {tab === 'purchase' && (
        <SupplierGroups rows={visible(byKind.purchase)} empty="Nessun acquisto registrato." render={(rows) => (
          <table className="cp-table cp-table-card">
            <thead>
              <tr>
                <th>Serie</th><th>Articolo</th><th>Finitura</th><th>Formato</th><th>Spess.</th>
                <th className="num">Prezzo</th><th className="num">Progetto</th><th>Ultima sped.</th>
                {years.map(y => <th key={y} className="num cp-year">{y}</th>)}
                <th className="num">Totale</th>{canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="cp-strong">{r.series || '—'}</td>
                  <td>{r.article || '—'}{r.kind === 'invoice' && <div className="cp-muted">{r.article_code ? `${r.article_code} · ` : ''}<SourceBadge kind="invoice" /></div>}</td>
                  <td>{r.finish || '—'}</td>
                  <td className="nowrap">{r.size || '—'}</td>
                  <td className="nowrap">{r.thickness || '—'}</td>
                  <td className="num cp-price-strong" title={r.kind === 'invoice' && r.min_price !== r.max_price ? `min ${fmtPrice(r.min_price)} · max ${fmtPrice(r.max_price)}` : undefined}>
                    {fmtPrice(r.price)}
                    {r.kind === 'invoice' && r.min_price !== r.max_price && <div className="cp-muted">{fmtPrice(r.min_price)}–{fmtPrice(r.max_price)}</div>}
                  </td>
                  <td className="num">{r.project_price != null ? fmtPrice(r.project_price) : ''}</td>
                  <td className="nowrap">{fmtDate(r.date)}{r.notes && <div className="cp-muted cp-note-inline" title={r.notes}>{r.notes}</div>}</td>
                  {years.map(y => <td key={y} className={`num cp-year ${r.quantities?.[y] ? '' : 'empty'}`}>{r.quantities?.[y] ? fmtNum(r.quantities[y]) : '·'}</td>)}
                  <td className="num cp-strong">{totalQty(r.quantities) ? fmtNum(totalQty(r.quantities)) : '—'}</td>
                  {canEdit && <td className="cp-actions">{r.kind !== 'invoice' && <RowActions onEdit={() => setEditing(r)} onDelete={() => removeItem(r)} />}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )} />
      )}

      {tab === 'net_price' && (
        <SupplierGroups rows={visible(byKind.net_price)} empty="Nessun listino netto per questo cliente." render={(rows) => (
          <table className="cp-table cp-table-card">
            <thead>
              <tr><th>Serie</th><th>Articolo</th><th>Finitura</th><th>Formato</th><th>Spess.</th><th className="num">Prezzo netto</th><th className="num">Progetto</th><th>Data</th><th>Note</th>{canEdit && <th />}</tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="cp-strong">{r.series || '—'}</td>
                  <td>{r.article || '—'}</td>
                  <td>{r.finish || '—'}</td>
                  <td className="nowrap">{r.size || '—'}</td>
                  <td className="nowrap">{r.thickness || '—'}</td>
                  <td className="num cp-price-strong">{fmtPrice(r.price)}</td>
                  <td className="num">{r.project_price != null ? fmtPrice(r.project_price) : ''}</td>
                  <td className="nowrap">{fmtDate(r.date)}</td>
                  <td className="cp-wrap">{r.notes || ''}</td>
                  {canEdit && <td className="cp-actions"><RowActions onEdit={() => setEditing(r)} onDelete={() => removeItem(r)} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )} />
      )}

      {tab === 'offer' && (
        <SupplierGroups rows={visible(byKind.offer).sort((a, b) => (b.date || '').localeCompare(a.date || ''))} empty="Nessuna offerta per questo cliente." render={(rows) => (
          <table className="cp-table cp-table-card">
            <thead>
              <tr><th>Data</th><th>Serie</th><th>Articolo</th><th>Finitura</th><th>Formato</th><th>Spess.</th><th className="num">Prezzo</th><th>Quantità</th><th className="num">Totale</th><th>Tipo</th><th>Progetto</th><th>Consegna</th><th>Note</th>{canEdit && <th />}</tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="nowrap">{fmtDate(r.date)}</td>
                  <td className="cp-strong">{r.series || '—'}</td>
                  <td>{r.article || '—'}</td>
                  <td>{r.finish || '—'}</td>
                  <td className="nowrap">{r.size || '—'}</td>
                  <td className="nowrap">{r.thickness || '—'}</td>
                  <td className="num cp-price-strong">{fmtPrice(r.price)}</td>
                  <td className="nowrap">{r.quantity_text || '—'}</td>
                  <td className="num">{r.total_amount != null ? fmtPrice(r.total_amount) : '—'}</td>
                  <td>{r.offer_type ? <span className={`cp-badge ${/progett/i.test(r.offer_type) ? 'cp-badge-project' : 'cp-badge-retail'}`}>{r.offer_type}</span> : '—'}</td>
                  <td>{r.project_name || '—'}{(r.project_number || r.project_phase) && <div className="cp-muted">{[r.project_number && `n. ${r.project_number}`, r.project_phase].filter(Boolean).join(' · ')}</div>}</td>
                  <td className="nowrap">{fmtDate(r.delivery_date)}</td>
                  <td className="cp-wrap">{r.notes || ''}</td>
                  {canEdit && <td className="cp-actions"><RowActions onEdit={() => setEditing(r)} onDelete={() => removeItem(r)} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )} />
      )}

      {tab === 'notes' && (
        <section className="cp-notes">
          {canEdit && <button className="cp-btn" onClick={() => setEditingNote({ kind: 'quotation', title: '', content: '' })}>+ Nuova nota</button>}
          {!card.notes.length && <div className="cp-empty">Nessuna quotazione o nota.</div>}
          {(['quotation', 'project', 'other'] as const).map(k => [NOTE_KIND_LABELS[k], card.notes.filter(n => (NOTE_KIND_LABELS[n.kind] ? n.kind : 'other') === k)] as [string, any[]]).filter(([, list]) => list.length).map(([kind, notes]) => (
            <div key={kind} className="cp-notes-group">
              <h3>{kind}</h3>
              <div className="cp-notes-grid">
                {notes.map(n => <NoteCard key={n.id} note={n} canEdit={canEdit} onEdit={() => setEditingNote(n)} onDelete={() => removeNote(n)} />)}
              </div>
            </div>
          ))}
        </section>
      )}

      {tab === 'imports' && canEdit && (
        <section className="cp-imports">
          <p className="cp-muted">Ricaricando un file della stessa scheda, le righe dei file precedenti vengono sostituite. Le righe inserite a mano restano.</p>
          {!card.imports.length && <div className="cp-empty">Nessun file caricato.</div>}
          {card.imports.map(imp => (
            <div key={imp.id} className="cp-import-row">
              <div>
                <div className="cp-strong">{imp.filename}</div>
                <div className="cp-muted">{fmtDate(imp.created_at)} · {imp.uploaded_by_name || ''} · {fmtNum(imp.summary?.purchase || 0)} acquisti, {fmtNum(imp.summary?.net_price || 0)} listini, {fmtNum(imp.summary?.offer || 0)} offerte, {fmtNum(imp.summary?.notes || 0)} note</div>
                {imp.summary?.unmatched_suppliers?.length > 0 && <div className="cp-muted">Fornitori non riconosciuti: {imp.summary.unmatched_suppliers.join(', ')}</div>}
              </div>
              <button className="cp-btn cp-btn-danger" onClick={() => removeImport(imp)}>Elimina</button>
            </div>
          ))}
        </section>
      )}

      {editing && (
        <ItemModal
          item={editing}
          companies={companies}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); flash('Riga salvata'); }}
          clientId={card.client.id}
        />
      )}
      {editingNote && (
        <NoteModal
          note={editingNote}
          companies={companies}
          onClose={() => setEditingNote(null)}
          onSaved={() => { setEditingNote(null); load(); flash('Nota salvata'); }}
          clientId={card.client.id}
        />
      )}
      {importing && (
        <ImportModal
          clientId={card.client.id}
          clientName={card.client.name}
          companies={companies}
          onClose={() => setImporting(false)}
          onDone={(s) => { setImporting(false); load(); flash(`Importati ${s.purchase} acquisti, ${s.net_price} listini, ${s.offer} offerte e ${s.notes} note`); }}
        />
      )}
    </div>
  );
};

// ---------------- pieces ----------------

const SupplierGroups: React.FC<{ rows: any[]; empty: string; render: (rows: any[]) => React.ReactNode }> = ({ rows, empty, render }) => {
  if (!rows.length) return <div className="cp-empty">{empty}</div>;
  return (
    <div className="cp-groups">
      {groupBySupplier(rows, supplierOf).map(([name, list]) => (
        <section key={name} className="cp-group">
          <div className="cp-group-head">
            <h3>{name}</h3>
            <span className="cp-muted">{list.length} {list.length === 1 ? 'riga' : 'righe'}</span>
          </div>
          <div className="cp-table-wrap">{render(list)}</div>
        </section>
      ))}
    </div>
  );
};

const RowActions: React.FC<{ onEdit: () => void; onDelete: () => void }> = ({ onEdit, onDelete }) => (
  <span className="cp-row-actions">
    <button onClick={onEdit} title="Modifica" aria-label="Modifica">✎</button>
    <button onClick={onDelete} title="Elimina" aria-label="Elimina">✕</button>
  </span>
);

const NoteCard: React.FC<{ note: any; canEdit: boolean; onEdit: () => void; onDelete: () => void }> = ({ note, canEdit, onEdit, onDelete }) => {
  const [open, setOpen] = useState(false);
  const long = note.content.length > 600;
  return (
    <article className="cp-note">
      <header>
        <div>
          <h4>{note.title}</h4>
          {note.company_name && <span className="cp-chip">{note.company_name}</span>}
        </div>
        {canEdit && <RowActions onEdit={onEdit} onDelete={onDelete} />}
      </header>
      <pre className={`cp-note-text ${long && !open ? 'clamped' : ''}`}>{note.content}</pre>
      {long && <button className="cp-linkbtn" onClick={() => setOpen(!open)}>{open ? 'Mostra meno' : 'Mostra tutto'}</button>}
    </article>
  );
};

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }> = ({ title, onClose, children, wide }) => (
  <div className="cp-modal-backdrop" onClick={onClose}>
    <div className={`cp-modal ${wide ? 'wide' : ''}`} onClick={e => e.stopPropagation()} role="dialog" aria-label={title}>
      <header><h2>{title}</h2><button onClick={onClose} aria-label="Chiudi">✕</button></header>
      {children}
    </div>
  </div>
);

const Field: React.FC<{ label: string; children: React.ReactNode; wide?: boolean }> = ({ label, children, wide }) => (
  <label className={`cp-field ${wide ? 'wide' : ''}`}><span>{label}</span>{children}</label>
);

const ItemModal: React.FC<{ item: any; companies: { id: string; name: string }[]; clientId: string; onClose: () => void; onSaved: () => void }> = ({ item, companies, clientId, onClose, onSaved }) => {
  const [f, setF] = useState<any>({ ...item, quantities: { ...(item.quantities || {}) } });
  const [newYear, setNewYear] = useState(String(new Date().getFullYear()));
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    setSaving(true); setErr('');
    try {
      const body: any = {};
      for (const k of ['kind', 'company_id', 'series', 'article', 'finish', 'size', 'thickness', 'price', 'project_price', 'unit', 'date',
        'quantities', 'quantity_text', 'total_amount', 'offer_type', 'project_name', 'project_number', 'project_phase', 'delivery_date', 'notes']) {
        if (f[k] !== undefined) body[k] = f[k];
      }
      if (!f.company_id && f.supplier_name && !item.id) body.supplier_name = f.supplier_name;
      const r = await apiService.saveCustomerPriceItem(clientId, body, item.id);
      if (!r.success) throw new Error(r.error);
      onSaved();
    } catch (e: any) {
      setErr(e?.response?.data?.error || e.message || 'Errore');
    } finally { setSaving(false); }
  };

  const years = Object.keys(f.quantities || {}).sort();
  return (
    <Modal title={item.id ? 'Modifica riga' : 'Nuova riga'} onClose={onClose} wide>
      <div className="cp-form">
        <Field label="Tipo">
          <select value={f.kind} onChange={set('kind')}>
            <option value="purchase">{KIND_LABELS.purchase}</option>
            <option value="net_price">{KIND_LABELS.net_price}</option>
            <option value="offer">{KIND_LABELS.offer}</option>
          </select>
        </Field>
        <Field label="Fornitore">
          <select value={f.company_id || ''} onChange={set('company_id')}>
            <option value="">{f.supplier_name && !f.company_id ? `${f.supplier_name} (non collegato)` : '—'}</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Serie"><input value={f.series || ''} onChange={set('series')} /></Field>
        <Field label="Articolo / colore"><input value={f.article || ''} onChange={set('article')} /></Field>
        <Field label="Finitura"><input value={f.finish || ''} onChange={set('finish')} /></Field>
        <Field label="Formato"><input value={f.size || ''} onChange={set('size')} placeholder="60x120" /></Field>
        <Field label="Spessore"><input value={f.thickness || ''} onChange={set('thickness')} placeholder="9 mm" /></Field>
        <Field label="Unità"><input value={f.unit || ''} onChange={set('unit')} placeholder="m2" /></Field>
        <Field label="Prezzo €"><input inputMode="decimal" value={f.price ?? ''} onChange={set('price')} /></Field>
        <Field label="Prezzo progetto €"><input inputMode="decimal" value={f.project_price ?? ''} onChange={set('project_price')} /></Field>
        <Field label={f.kind === 'purchase' ? 'Ultima spedizione' : 'Data'}><input type="date" value={f.date || ''} onChange={set('date')} /></Field>

        {f.kind === 'purchase' && (
          <div className="cp-field wide">
            <span>Quantità per anno</span>
            <div className="cp-years">
              {years.map(y => (
                <label key={y} className="cp-year-input">{y}
                  <input inputMode="decimal" value={f.quantities[y] ?? ''} onChange={e => setF({ ...f, quantities: { ...f.quantities, [y]: e.target.value } })} />
                </label>
              ))}
              <span className="cp-year-add">
                <input value={newYear} onChange={e => setNewYear(e.target.value)} maxLength={4} />
                <button type="button" className="cp-btn" onClick={() => /^\d{4}$/.test(newYear) && !f.quantities[newYear] && setF({ ...f, quantities: { ...f.quantities, [newYear]: '' } })}>+ anno</button>
              </span>
            </div>
          </div>
        )}

        {f.kind === 'offer' && (
          <>
            <Field label="Quantità"><input value={f.quantity_text || ''} onChange={set('quantity_text')} placeholder="8000 m2" /></Field>
            <Field label="Totale €"><input inputMode="decimal" value={f.total_amount ?? ''} onChange={set('total_amount')} /></Field>
            <Field label="Tipo offerta"><input value={f.offer_type || ''} onChange={set('offer_type')} placeholder="Retail / Progetto" /></Field>
            <Field label="Progetto"><input value={f.project_name || ''} onChange={set('project_name')} /></Field>
            <Field label="N. progetto"><input value={f.project_number || ''} onChange={set('project_number')} /></Field>
            <Field label="Fase"><input value={f.project_phase || ''} onChange={set('project_phase')} /></Field>
            <Field label="Consegna prevista"><input type="date" value={f.delivery_date || ''} onChange={set('delivery_date')} /></Field>
          </>
        )}
        <Field label="Note" wide><textarea rows={2} value={f.notes || ''} onChange={set('notes')} /></Field>
      </div>
      {err && <div className="cp-alert">{err}</div>}
      <footer className="cp-modal-foot">
        <button className="cp-btn" onClick={onClose}>Annulla</button>
        <button className="cp-btn cp-btn-primary" onClick={save} disabled={saving}>{saving ? 'Salvataggio…' : 'Salva'}</button>
      </footer>
    </Modal>
  );
};

const NoteModal: React.FC<{ note: any; companies: { id: string; name: string }[]; clientId: string; onClose: () => void; onSaved: () => void }> = ({ note, companies, clientId, onClose, onSaved }) => {
  const [f, setF] = useState<any>({ ...note });
  const [err, setErr] = useState('');
  const save = async () => {
    try {
      const r = await apiService.saveCustomerPriceNote(clientId, { kind: f.kind, title: f.title, content: f.content, company_id: f.company_id || null }, note.id);
      if (!r.success) throw new Error(r.error);
      onSaved();
    } catch (e: any) { setErr(e?.response?.data?.error || e.message || 'Errore'); }
  };
  return (
    <Modal title={note.id ? 'Modifica nota' : 'Nuova nota'} onClose={onClose} wide>
      <div className="cp-form">
        <Field label="Tipo">
          <select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })}>
            {Object.entries(NOTE_KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Fornitore">
          <select value={f.company_id || ''} onChange={e => setF({ ...f, company_id: e.target.value })}>
            <option value="">—</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Titolo" wide><input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Testo" wide><textarea rows={12} value={f.content} onChange={e => setF({ ...f, content: e.target.value })} /></Field>
      </div>
      {err && <div className="cp-alert">{err}</div>}
      <footer className="cp-modal-foot">
        <button className="cp-btn" onClick={onClose}>Annulla</button>
        <button className="cp-btn cp-btn-primary" onClick={save}>Salva</button>
      </footer>
    </Modal>
  );
};

const SHEET_TYPE: Record<string, string> = { purchase: 'Acquistato', net_price: 'Listino netto', offer: 'Offerte' };

const ImportModal: React.FC<{ clientId: string; clientName: string; companies: { id: string; name: string }[]; onClose: () => void; onDone: (summary: any) => void }> = ({ clientId, clientName, companies, onClose, onDone }) => {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [sheets, setSheets] = useState<Set<string>>(new Set());
  const [map, setMap] = useState<Record<string, string>>({});
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const choose = async (f: File) => {
    setFile(f); setPreview(null); setErr(''); setBusy(true);
    try {
      const r = await apiService.previewCustomerPriceImport(clientId, f);
      if (!r.success) throw new Error(r.error);
      setPreview(r.data);
      setSheets(new Set(r.data.sheets.filter((s: any) => s.type !== 'empty').map((s: any) => s.name)));
      setMap(Object.fromEntries(r.data.suppliers.map((s: any) => [s.name, s.company_id || ''])));
    } catch (e: any) { setErr(e?.response?.data?.error || e.message || 'File non leggibile'); }
    finally { setBusy(false); }
  };

  const run = async () => {
    if (!file) return;
    setBusy(true); setErr('');
    try {
      const r = await apiService.importCustomerPrices(clientId, file, {
        sheets: [...sheets], replace,
        supplier_map: Object.fromEntries(Object.entries(map).map(([k, v]) => [k, v || null])),
      });
      if (!r.success) throw new Error(r.error);
      onDone(r.data.summary);
    } catch (e: any) { setErr(e?.response?.data?.error || e.message || 'Importazione non riuscita'); }
    finally { setBusy(false); }
  };

  const toggle = (name: string) => { const s = new Set(sheets); s.has(name) ? s.delete(name) : s.add(name); setSheets(s); };
  const usedSuppliers = preview ? preview.suppliers : [];

  return (
    <Modal title={`Carica Excel · ${clientName}`} onClose={onClose} wide>
      {!preview && (
        <div className="cp-drop" onClick={() => input.current?.click()}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) choose(f); }}>
          <input ref={input} type="file" accept=".xlsx,.xlsm,.xls" hidden onChange={e => e.target.files?.[0] && choose(e.target.files[0])} />
          <strong>{busy ? 'Lettura del file…' : 'Trascina qui il file Excel del cliente o clicca per sceglierlo'}</strong>
          <span className="cp-muted">Fogli riconosciuti: FATTURATO (acquistato), LISTINO … (listini netti), OFFERTE … (offerte). Gli altri fogli diventano note.</span>
        </div>
      )}
      {preview && (
        <div className="cp-import">
          <div className="cp-stats cp-stats-sm">
            <div className="cp-stat"><span>Acquistato</span><strong>{preview.totals.purchase}</strong></div>
            <div className="cp-stat"><span>Listini netti</span><strong>{preview.totals.net_price}</strong></div>
            <div className="cp-stat"><span>Offerte</span><strong>{preview.totals.offer}</strong></div>
            <div className="cp-stat"><span>Note</span><strong>{preview.totals.notes}</strong></div>
          </div>
          <h3>Fogli da importare</h3>
          <div className="cp-sheet-list">
            {preview.sheets.filter((s: any) => s.type !== 'empty').map((s: any) => (
              <label key={s.name} className="cp-sheet">
                <input type="checkbox" checked={sheets.has(s.name)} onChange={() => toggle(s.name)} />
                <span className="cp-strong">{s.name}</span>
                <span className="cp-muted">{s.type === 'items' ? `${SHEET_TYPE[s.kind] || s.kind} · ${s.rows} righe${s.notes ? ' + note' : ''}` : 'Nota di testo'}</span>
              </label>
            ))}
          </div>
          <h3>Fornitori</h3>
          <p className="cp-muted">Collega i nomi scritti nel file ai fornitori dell'app. Quelli lasciati vuoti restano col nome del file.</p>
          <div className="cp-supplier-map">
            {usedSuppliers.map((s: any) => (
              <label key={s.name} className="cp-map-row">
                <span>{s.name}</span>
                <select className="cp-input" value={map[s.name] || ''} onChange={e => setMap({ ...map, [s.name]: e.target.value })}>
                  <option value="">— non collegato —</option>
                  {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            ))}
          </div>
          {(preview.existing.items > 0 || preview.existing.notes > 0) && (
            <label className="cp-check">
              <input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} />
              Sostituisci i dati dei file caricati prima ({preview.existing.items} righe, {preview.existing.notes} note). Le righe inserite a mano restano.
            </label>
          )}
        </div>
      )}
      {err && <div className="cp-alert">{err}</div>}
      <footer className="cp-modal-foot">
        <button className="cp-btn" onClick={onClose}>Annulla</button>
        {preview && <button className="cp-btn cp-btn-primary" onClick={run} disabled={busy || !sheets.size}>{busy ? 'Importazione…' : 'Importa'}</button>}
      </footer>
    </Modal>
  );
};

export default CustomerPriceCard;
