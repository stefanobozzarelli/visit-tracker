import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { fmtNum } from '../utils/numberFormat';
import { KIND_LABELS, NOTE_KIND_LABELS, fmtPrice, fmtDate, totalQty, SourceBadge, sourceLabel } from './customerPriceShared';
import '../styles/ProjectDetail.css';
import '../styles/CustomerPrices.css';
import { tr } from '../i18n';
import { PriceTypeBadge, PriceTypeSelect, offerItemPriceType } from '../utils/priceTypes';

/* ========================================
   PREZZI CLIENTI — the card of one client, the same for every client:
   Riepilogo · Prezzi in vigore · Acquistato · Listini · Offerte e progetti ·
   Prezzi nei testi · Relazioni e note
   ======================================== */

type Tab = 'summary' | 'current' | 'purchase' | 'net_price' | 'offer' | 'cited' | 'notes' | 'imports';

/* Prezzo in vigore: for every article (supplier + series + article + finish + size + thickness)
   the price with the most recent date; on the same date the invoiced price wins over an offer,
   an offer over a quotation, a quotation over the price list. Rows without a date are the oldest. */
const PRIORITY = (r: any) => (r.kind === 'purchase' || r.kind === 'invoice' ? 4
  : r.kind === 'offer' ? (/^QUOTAZ/i.test(r.price_source || '') ? 2 : 3) : 1);

// The kind of price is part of the key: the same article can have a retail and a project price
const articleKey = (r: any) => [supplierOf(r), r.series, r.article, r.finish, r.size, r.thickness, r.price_type].map(v => String(v || '').toUpperCase().trim()).join('|');

interface CurrentPrice { key: string; current: any; others: any[]; conflict: boolean }

function currentPrices(rows: any[]): CurrentPrice[] {
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    if (r.price == null) continue;
    const k = articleKey(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  return [...groups.entries()].map(([key, list]) => {
    list.sort((a, b) => (b.date || '').localeCompare(a.date || '') || PRIORITY(b) - PRIORITY(a));
    const [current, ...others] = list;
    const conflict = !!current.date && others.some(o => o.date === current.date && Number(o.price) !== Number(current.price));
    return { key, current, others, conflict };
  }).sort((a, b) => [a.current.series, a.current.article, a.current.finish, a.current.size].join(' ').localeCompare([b.current.series, b.current.article, b.current.finish, b.current.size].join(' ')));
}

/* Offers and projects registered in the app (sections Offerte and Progetti), shown in "Offerte e progetti" */
const OFFER_STATUS: Record<string, string> = { draft: 'Bozza', sent: 'Inviata', accepted: 'Accettata', rejected: 'Rifiutata', expired: 'Scaduta' };
const PROJECT_STATUS: Record<string, string> = { ATTIVO: 'Attivo', COMPLETATO: 'Completato', SOSPESO: 'Sospeso', CANCELLATO: 'Cancellato' };
const fmtMoney = (v: any, cur = 'EUR') => (v == null || v === '' ? '—' : `${fmtNum(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'EUR' ? '€' : cur}`);
const listOf = (r: any): any[] => (r?.success && Array.isArray(r.data) ? r.data : []);

const pct = (cur: number, prev: number) => (prev > 0 ? ((cur - prev) / prev) * 100 : null);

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
const supplierLabel = (n: string) => (n === 'Senza fornitore' ? tr('Senza fornitore') : n);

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
  const { user } = useAuth();
  const navigate = useNavigate();
  const [card, setCard] = useState<Card | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('summary');
  const [noteKind, setNoteKind] = useState('');
  const [filter, setFilter] = useState('');
  // Only the rows whose kind of price is still to be checked
  const [onlyToVerify, setOnlyToVerify] = useState(false);
  const [openHistory, setOpenHistory] = useState<string | null>(null); // retail row whose price history is open
  const [supplier, setSupplier] = useState('');
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [editing, setEditing] = useState<any | null>(null);       // row being edited / created
  const [editingNote, setEditingNote] = useState<any | null>(null);
  const [importing, setImporting] = useState(false);
  const [message, setMessage] = useState('');
  const [appOffers, setAppOffers] = useState<any[]>([]);
  const [appProjects, setAppProjects] = useState<any[]>([]);

  const load = useCallback(() => {
    if (!clientId) return;
    apiService.getCustomerPriceCard(clientId)
      .then(r => r.success ? setCard(r.data) : setError(r.error || tr('Errore')))
      .catch(e => setError(e?.response?.data?.error || tr('Impossibile caricare la scheda')));
  }, [clientId]);

  useEffect(() => { load(); }, [load]);
  // Offers and projects from their own sections of the app
  useEffect(() => {
    if (!clientId) return;
    apiService.getOffers({ client_id: clientId }).then(r => setAppOffers(listOf(r))).catch(() => setAppOffers([]));
    Promise.all([
      apiService.getProjects({ client_id: clientId }).then(r => listOf(r).map(p => ({ ...p, role: '' }))).catch(() => []),
      apiService.getProjects({ developer_client_id: clientId }).then(r => listOf(r).map(p => ({ ...p, role: 'Sviluppatore' }))).catch(() => []),
      apiService.getProjects({ architect_client_id: clientId }).then(r => listOf(r).map(p => ({ ...p, role: 'Architetto' }))).catch(() => []),
    ]).then(lists => {
      const seen = new Set<string>();
      setAppProjects(lists.flat().filter(p => (seen.has(p.id) ? false : (seen.add(p.id), true))));
    });
  }, [clientId]);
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
      price_type: g.price_type, promo_name: g.promo_name,
    }));
    return [...inv, ...excel];
  }, [card]);

  // Client price list from the invoices.
  // Retail: one list price per article, changed only when confirmed (first and last invoice at that price).
  const retailList = useMemo(() => (card?.invoice_purchases || [])
    .filter(g => g.price_type === 'retail' && g.list)
    .map(g => ({
      id: `list:${g.key}`, key: g.key, article_key: g.article_key, company_id: g.company_id, company_name: g.company_name,
      article: g.description, article_code: g.article_code, unit: g.unit, price_type: 'retail', list: g.list,
      periods: pricePeriods(g.history || []),
      price: g.list.price, date: g.list.last_date,
      supplier_price: g.list_price != null && Number(g.list_price) > 0 ? Number(g.list_price) : null, list_name: g.list_name,
    })), [card]);
  // Project, promotional and special prices (and those still to check): every invoice, each with its date
  const specialLines = useMemo(() => (card?.invoice_purchases || [])
    .filter(g => g.price_type !== 'retail')
    .flatMap(g => (g.history || []).filter((h: any) => h.price != null).map((h: any, n: number) => ({
      id: `sp:${g.key}:${n}`, company_name: g.company_name, article: g.description, article_code: g.article_code, unit: g.unit,
      price_type: g.price_type, promo_name: g.promo_name, price: h.price, date: h.date, quantity: h.quantity,
      invoice_id: h.invoice_id, invoice_number: h.invoice_number,
      project_id: h.project_id, project_name: h.project_name, project_code: h.project_code,
      supplier_price: g.list_price != null && Number(g.list_price) > 0 ? Number(g.list_price) : null,
    })))
    // Project and promotional prices of the offers made in the app (section Offerte)
    .concat(appOffers.flatMap(o => (o.items || [])
      .filter((i: any) => offerItemPriceType(i) !== 'retail' && Number(i.prezzo_unitario) > 0)
      .map((i: any) => ({
        id: `of:${i.id}`, company_name: o.company?.name, article: [i.serie, i.articolo, i.finitura, i.formato].filter(Boolean).join(' · '),
        article_code: i.article?.code || null, unit: i.unita_misura, price_type: offerItemPriceType(i), promo_name: i.promo_name,
        price: Number(i.prezzo_unitario), date: String(i.data || o.offer_date || '').slice(0, 10) || null, quantity: Number(i.quantita) || 0,
        offer_id: o.id, offer_status: o.status,
        project_id: i.project_id || o.project_id || null,
        project_name: (i.project_id && i.project_id !== o.project_id ? null : o.project?.project_name) || i.progetto_nome || null,
        project_code: (!i.project_id || i.project_id === o.project_id) ? (o.project?.project_code || null) : null,
        supplier_price: i.article?.list_price != null && Number(i.article.list_price) > 0 ? Number(i.article.list_price) : null,
        // Invoices linked to this offer (same article, when the offer line has one)
        invoiced: (card?.invoice_purchases || []).flatMap(g => (g.history || [])
          .filter((h: any) => h.offer_id === o.id && (!i.article_id || g.article_key === i.article_id))
          .map((h: any) => ({ id: h.invoice_id, number: h.invoice_number, date: h.date }))),
      }))))
    .sort((a: any, b: any) => (b.date || '').localeCompare(a.date || '')), [card, appOffers]);
  const pendingCount = retailList.filter(r => r.list.pending).length;

  // Opens the invoice a price comes from (only for who can see Amministrazione)
  const canSeeInvoices = user?.role === 'master_admin' || user?.role === 'manager' || (user?.role === 'admin' && (user as any)?.can_view_revenue);
  const InvoiceLink: React.FC<{ id?: string | null; children: React.ReactNode; title?: string }> = ({ id, children, title }) =>
    id && canSeeInvoices
      ? <button className="cp-linkbtn" title={title || tr('Apri la fattura')} onClick={() => navigate(`/amministrazione/fatturato?invoice=${id}`)}>{children}</button>
      : <>{children}</>;

  const confirmListPrice = async (r: any) => {
    const p = r.list.pending;
    await apiService.confirmCustomerListPrice(clientId!, { company_id: r.company_id, article_key: r.article_key, price: p.price, date: p.date, invoice_id: p.invoice_id, invoice_number: p.invoice_number });
    load();
  };
  const ignoreListPrice = async (r: any) => {
    await apiService.ignoreCustomerListPrice(clientId!, { company_id: r.company_id, article_key: r.article_key, until: r.list.pending?.date });
    load();
  };
  const discountOf = (price: any, supplierPrice: number | null) =>
    supplierPrice && price != null ? `${fmtNum(Math.round((1 - Number(price) / supplierPrice) * 1000) / 10)}%` : '';

  const byKind = useMemo(() => ({
    purchase: purchases,
    net_price: (card?.items || []).filter(i => i.kind === 'net_price'),
    offer: (card?.items || []).filter(i => i.kind === 'offer'),
    cited: (card?.items || []).filter(i => i.kind === 'cited'),
  }), [card, purchases]);

  const current = useMemo(() => currentPrices([...byKind.purchase, ...byKind.offer, ...byKind.net_price]), [byKind]);

  const suppliers = useMemo(() => {
    const s = new Set<string>();
    [...byKind.purchase, ...byKind.net_price, ...byKind.offer, ...byKind.cited].forEach(r => s.add(supplierOf(r)));
    appOffers.forEach(o => o.company?.name && s.add(o.company.name));
    appProjects.forEach(p => p.supplier?.name && s.add(p.supplier.name));
    return [...s].sort();
  }, [byKind, appOffers, appProjects]);

  // App offers and projects, with the same supplier chip and text filter as the Excel rows
  const shownOffers = useMemo(() => appOffers
    .filter(o => (!supplier || o.company?.name === supplier) && matches({
      company_name: o.company?.name, project_name: [o.project?.project_name, ...(o.items || []).map((i: any) => i.progetto_nome)].filter(Boolean).join(' '), notes: [o.notes, ...(o.items || []).map((i: any) => [i.serie, i.articolo, i.finitura, i.formato, i.progetto_nome].filter(Boolean).join(' '))].filter(Boolean).join(' '),
    }, words) && (!onlyToVerify || (o.items || []).some((i: any) => offerItemPriceType(i) === 'da_verificare')))
    .sort((a, b) => String(b.offer_date || '').localeCompare(String(a.offer_date || ''))), [appOffers, supplier, words, onlyToVerify]);
  const shownProjects = useMemo(() => appProjects
    .filter(p => (!supplier || p.supplier?.name === supplier) && matches({
      company_name: p.supplier?.name, project_name: [p.project_name, p.project_code, p.item].filter(Boolean).join(' '), notes: p.note,
    }, words))
    .sort((a, b) => String(b.registration_date || b.created_at || '').localeCompare(String(a.registration_date || a.created_at || ''))), [appProjects, supplier, words]);

  const toVerifyCount = useMemo(() => [...byKind.purchase, ...byKind.net_price, ...byKind.offer, ...byKind.cited]
    .filter(r => r.price_type === 'da_verificare').length, [byKind]);

  const visible = (rows: any[]) => rows.filter(r => (!supplier || supplierOf(r) === supplier) && matches(r, words) && (!onlyToVerify || r.price_type === 'da_verificare'));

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
    const notes = card?.notes || [];
    const lastTrip = notes.filter(n => n.kind === 'trip' && n.note_date).map(n => n.note_date).sort().pop() || null;
    const lastOffer = [...notes.filter(n => n.kind === 'quotation' || n.kind === 'project').map(n => n.note_date),
      ...(card?.items || []).filter(i => i.kind === 'offer').map(i => i.date),
      ...appOffers.map(o => String(o.offer_date || '').slice(0, 10))].filter(Boolean).sort().pop() || null;
    return { lastDate, thisYear, qtyYear, avg, lastTrip, lastOffer };
  }, [purchases, years, card, appOffers]);

  const flash = (m: string) => { setMessage(m); setTimeout(() => setMessage(''), 4000); };

  const removeItem = async (r: any) => {
    if (!window.confirm(tr('Eliminare la riga {name}?', { name: [r.series, r.article, r.size].filter(Boolean).join(' ') }))) return;
    await apiService.deleteCustomerPriceItem(r.id);
    load();
  };
  const removeNote = async (n: any) => {
    if (!window.confirm(tr('Eliminare la nota "{title}"?', { title: n.title }))) return;
    await apiService.deleteCustomerPriceNote(n.id);
    load();
  };
  const removeImport = async (imp: any) => {
    if (!window.confirm(tr('Eliminare tutte le righe e le note importate da "{name}"?', { name: imp.filename }))) return;
    await apiService.deleteCustomerPriceImport(imp.id);
    load();
  };

  if (error) return <div className="cp-page pd-page"><button className="pd-back" onClick={() => navigate('/prezzi-clienti')}>‹ {tr('Prezzi clienti')}</button><div className="cp-alert">{error}</div></div>;
  if (!card) return <div className="cp-page pd-page"><div className="cp-empty">{tr('Caricamento…')}</div></div>;

  const canEdit = card.can_edit;
  const tabs: { key: Tab; label: string; n: number | null }[] = [
    { key: 'summary', label: 'Riepilogo', n: null },
    { key: 'current', label: 'Prezzi in vigore', n: current.length },
    { key: 'purchase', label: 'Acquistato', n: byKind.purchase.length },
    { key: 'net_price', label: 'Listini', n: byKind.net_price.length + retailList.length + specialLines.length },
    { key: 'offer', label: 'Offerte e progetti', n: byKind.offer.length + appOffers.length + appProjects.length },
    { key: 'cited', label: 'Prezzi nei testi', n: byKind.cited.length },
    { key: 'notes', label: 'Relazioni e note', n: card.notes.length },
    ...(canEdit ? [{ key: 'imports' as Tab, label: 'File caricati', n: card.imports.length }] : []),
  ];

  return (
    <div className="cp-page pd-page">
      <button className="pd-back" onClick={() => navigate(-1)}>‹ {tr('Indietro')}</button>
      <header className="pd-hero cp-card-head">
        <div className="cp-client-top">
          <span className="cp-avatar cp-avatar-lg">{card.client.name.slice(0, 2).toUpperCase()}</span>
          <div className="pd-hero-main">
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-code">{tr('Prezzi clienti')}</span>
              {(card.client.city || card.client.country) && <span className="pd-chip">{[card.client.city, card.client.country].filter(Boolean).join(', ')}</span>}
              {pendingCount > 0 && <span className="pd-status pause"><i />{tr('{n} prezzi da confermare', { n: pendingCount })}</span>}
            </div>
            <h1 className="pd-title">{card.client.name}</h1>
            <p className="pd-subtitle"><button className="cp-linkbtn" onClick={() => navigate(`/clients/${card.client.id}`)}>{tr('scheda cliente')} ›</button></p>
          </div>
        </div>
        {canEdit && (
          <div className="cp-head-actions">
            <button className="pd-btn" onClick={() => setImporting(true)}>{tr('Carica Excel')}</button>
            <button className="pd-btn pd-btn-primary" onClick={() => setEditing({ kind: tab === 'net_price' || tab === 'offer' || tab === 'cited' ? tab : 'purchase', unit: 'm2' })}>+ {tr('Aggiungi riga')}</button>
          </div>
        )}
      </header>

      <div className="cp-stats pd-kpis">
        <div className="cp-stat pd-kpi" style={{ '--pd-accent': 'var(--pantone-tibetan-red)' } as React.CSSProperties}><span>{tr('Articoli acquistati')}</span><strong>{fmtNum(byKind.purchase.length)}</strong></div>
        <div className="cp-stat pd-kpi" style={{ '--pd-accent': 'var(--pantone-spice-route)' } as React.CSSProperties}><span>{tr('Ultima spedizione')}</span><strong>{fmtDate(kpi.lastDate)}</strong></div>
        <div className="cp-stat pd-kpi" style={{ '--pd-accent': 'var(--pantone-sudan-brown)' } as React.CSSProperties}><span>{kpi.thisYear ? tr('Quantità {year}', { year: kpi.thisYear }) : tr('Quantità')}</span><strong>{kpi.thisYear ? `${fmtNum(kpi.qtyYear)} m²` : '—'}</strong></div>
        <div className="cp-stat pd-kpi" style={{ '--pd-accent': 'var(--pantone-aqua-splash)' } as React.CSSProperties}><span>{tr('Ultima visita')}</span><strong>{fmtDate(kpi.lastTrip)}</strong></div>
        <div className="cp-stat pd-kpi" style={{ '--pd-accent': 'var(--pantone-palm)' } as React.CSSProperties}><span>{tr('Ultima offerta')}</span><strong>{fmtDate(kpi.lastOffer)}</strong></div>
      </div>

      {message && <div className="cp-ok">{message}</div>}

      <nav className="cp-tabs">
        {tabs.map(t => (
          <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
            {tr(t.label)}{t.n !== null && <span>{t.n}</span>}
          </button>
        ))}
      </nav>

      {tab !== 'notes' && tab !== 'imports' && tab !== 'summary' && (
        <div className="cp-toolbar">
          <input className="cp-input cp-grow" placeholder={tr('Filtra: serie, colore, formato…')} value={filter} onChange={e => setFilter(e.target.value)} />
          <div className="cp-chips">
            <button className={`cp-chip cp-chip-btn ${!supplier ? 'active' : ''}`} onClick={() => setSupplier('')}>{tr('Tutti')}</button>
            {suppliers.map(s => <button key={s} className={`cp-chip cp-chip-btn ${supplier === s ? 'active' : ''}`} onClick={() => setSupplier(supplier === s ? '' : s)}>{supplierLabel(s)}</button>)}
          </div>
          <label className="cp-muted" style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            <input type="checkbox" checked={onlyToVerify} onChange={e => setOnlyToVerify(e.target.checked)} style={{ width: 'auto' }} />
            {tr('Solo prezzi da verificare')}{toVerifyCount > 0 && ` (${toVerifyCount})`}
          </label>
        </div>
      )}

      {tab === 'summary' && <Summary purchases={purchases} years={years} />}

      {tab === 'current' && (
        <>
          <p className="cp-muted cp-hint">{tr("Per ogni articolo il prezzo con la data più recente. A parità di data vale il fatturato, poi l'offerta, la quotazione e il listino. In giallo: stessa data con prezzi diversi, da verificare.")}</p>
          <SupplierGroups rows={current.filter(c => (!supplier || supplierOf(c.current) === supplier) && matches(c.current, words) && (!onlyToVerify || c.current.price_type === 'da_verificare')).map(c => ({ ...c.current, _cp: c }))} empty={tr('Nessun prezzo registrato.')} render={(rows) => (
            <table className="cp-table cp-table-card">
              <thead>
                <tr><th>{tr('Serie')}</th><th>{tr('Articolo')}</th><th>{tr('Finitura')}</th><th>{tr('Formato')}</th><th>{tr('Spess.')}</th><th className="num">{tr('Prezzo')}</th><th className="num">{tr('Speciale')}</th><th>{tr('Data')}</th><th>{tr('Fonte')}</th><th>{tr('Dettagli')}</th><th>{tr('Storico')}</th></tr>
              </thead>
              <tbody>
                {rows.map(r => <CurrentRow key={r._cp.key} cp={r._cp} />)}
              </tbody>
            </table>
          )} />
        </>
      )}

      {tab === 'purchase' && (
        <SupplierGroups rows={visible(byKind.purchase)} empty={tr('Nessun acquisto registrato.')} render={(rows) => (
          <table className="cp-table cp-table-card">
            <thead>
              <tr>
                <th>{tr('Serie')}</th><th>{tr('Articolo')}</th><th>{tr('Finitura')}</th><th>{tr('Formato')}</th><th>{tr('Spess.')}</th>
                <th className="num">{tr('Prezzo')}</th><th className="num">{tr('Speciale')}</th><th>{tr('Data prezzo')}</th>
                {years.map(y => <th key={y} className="num cp-year">{y}</th>)}
                <th className="num">{tr('Totale')}</th>{canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="cp-strong">{r.series || '—'}</td>
                  <td>{r.article || '—'}{r.kind === 'invoice' ? <div className="cp-muted">{r.article_code ? `${r.article_code} · ` : ''}<SourceBadge kind="invoice" /></div> : r.article_code && <div className="cp-muted">{r.article_code}</div>}<div><PriceTypeBadge type={r.price_type} promo={r.promo_name} /></div></td>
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
        <>
          <h3 className="cp-block-title">{tr('Listino retail del cliente')}{pendingCount > 0 && <span className="cp-badge cp-badge-offer" style={{ marginLeft: 8 }}>{tr('{n} prezzi da confermare', { n: pendingCount })}</span>}</h3>
          <p className="cp-muted cp-hint">{tr('Il prezzo di listino resta fermo: se una fattura ha un prezzo retail diverso, va confermato. Clic sul prezzo per aprire la fattura.')}</p>
          <SupplierGroups rows={visible(retailList)} empty={tr('Nessun prezzo retail fatturato.')} render={(rows) => (
            <table className="cp-table cp-table-card">
              <thead>
                <tr><th>{tr('Codice')}</th><th>{tr('Articolo')}</th><th className="num">{tr('Prezzo di listino')}</th><th>{tr('Primo fatturato')}</th><th>{tr('Ultimo fatturato')}</th><th className="num">{tr('Listino fornitore')}</th><th className="num">{tr('Sconto')}</th><th>{tr('Nuovo prezzo da confermare')}</th><th>{tr('Storico')}</th></tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <React.Fragment key={r.id}>
                  <tr className={r.list.pending ? 'cp-conflict' : ''}>
                    <td className="nowrap">{r.article_code || '—'}</td>
                    <td className="cp-strong">{r.article || '—'}</td>
                    <td className="num cp-price-strong"><InvoiceLink id={r.list.invoice_id}>{fmtPrice(r.list.price)}</InvoiceLink></td>
                    <td className="nowrap">{fmtDate(r.list.first_date)}</td>
                    <td className="nowrap"><InvoiceLink id={r.list.last_invoice_id}>{fmtDate(r.list.last_date)}</InvoiceLink>{r.list.last_invoice_number && <div className="cp-muted">{tr('n. {n}', { n: r.list.last_invoice_number })}</div>}</td>
                    <td className="num">{r.supplier_price != null ? fmtPrice(r.supplier_price) : '—'}{r.list_name && <div className="cp-muted">{r.list_name}</div>}</td>
                    <td className="num">{discountOf(r.list.price, r.supplier_price)}</td>
                    <td>
                      {r.list.pending ? (
                        <>
                          <InvoiceLink id={r.list.pending.invoice_id}><strong>{fmtPrice(r.list.pending.price)}</strong></InvoiceLink>
                          <span className="cp-muted"> · {fmtDate(r.list.pending.date)}{r.list.pending.invoice_number ? ` · ${tr('n. {n}', { n: r.list.pending.invoice_number })}` : ''}</span>
                          {canEdit && (
                            <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                              <button className="cp-btn cp-btn-primary" onClick={() => confirmListPrice(r)}>{tr('Conferma')}</button>
                              <button className="cp-btn" onClick={() => ignoreListPrice(r)}>{tr('Ignora')}</button>
                            </div>
                          )}
                        </>
                      ) : <span className="cp-muted">—</span>}
                    </td>
                    <td className="nowrap">
                      <button className="cp-linkbtn" onClick={() => setOpenHistory(openHistory === r.id ? null : r.id)}>
                        {openHistory === r.id ? tr('Chiudi') : r.periods.length === 1 ? tr('1 prezzo') : tr('{n} prezzi', { n: r.periods.length })}
                      </button>
                    </td>
                  </tr>
                  {openHistory === r.id && (
                    <tr className="cp-history-row">
                      <td colSpan={9}>
                        <table className="cp-table">
                          <thead><tr><th className="num">{tr('Prezzo')}</th><th>{tr('Dal')}</th><th>{tr('Ultima fatturazione')}</th><th className="num">{tr('Fatture')}</th><th className="num">{tr('Variazione')}</th></tr></thead>
                          <tbody>
                            {r.periods.map((p: any, i: number) => {
                              const prev = r.periods[i + 1];
                              const change = prev ? (p.price / prev.price - 1) * 100 : null;
                              return (
                                <tr key={i}>
                                  <td className="num cp-price-strong"><InvoiceLink id={p.last_invoice_id}>{fmtPrice(p.price)}</InvoiceLink>{Math.abs(p.price - Number(r.list.price)) <= 0.005 && <span className="cp-muted"> · {tr('listino')}</span>}</td>
                                  <td className="nowrap"><InvoiceLink id={p.first_invoice_id}>{fmtDate(p.first_date)}</InvoiceLink>{p.first_invoice_number && <span className="cp-muted"> · {tr('n. {n}', { n: p.first_invoice_number })}</span>}</td>
                                  <td className="nowrap"><InvoiceLink id={p.last_invoice_id}>{fmtDate(p.last_date)}</InvoiceLink>{p.last_invoice_number && <span className="cp-muted"> · {tr('n. {n}', { n: p.last_invoice_number })}</span>}</td>
                                  <td className="num">{p.invoices}</td>
                                  <td className="num">{change != null ? `${change > 0 ? '+' : ''}${fmtNum(Math.round(change * 10) / 10)}%` : '—'}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          )} />

          <h3 className="cp-block-title">{tr('Prezzi progetto, promozionali e speciali')}</h3>
          <p className="cp-muted cp-hint">{tr('Tutti i prezzi fatturati, uno per fattura, e quelli delle offerte. Clic sul prezzo per aprire la fattura o l\'offerta.')}</p>
          <SupplierGroups rows={visible(specialLines)} empty={tr('Nessun prezzo progetto o speciale fatturato.')} render={(rows) => (
            <table className="cp-table cp-table-card">
              <thead>
                <tr><th>{tr('Data')}</th><th>{tr('Codice')}</th><th>{tr('Articolo')}</th><th>{tr('Tipo di prezzo')}</th><th>{tr('Progetto')}</th><th className="num">{tr('Prezzo')}</th><th className="num">{tr('Listino fornitore')}</th><th className="num">{tr('Sconto')}</th><th>{tr('Fonte')}</th></tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className={r.invoiced?.length ? 'cp-row-invoiced' : undefined}>
                    <td className="nowrap">{fmtDate(r.date)}</td>
                    <td className="nowrap">{r.article_code || '—'}</td>
                    <td className="cp-strong">{r.article || '—'}</td>
                    <td><PriceTypeBadge type={r.price_type} promo={r.promo_name} /></td>
                    <td>{r.project_id
                      ? <button className="cp-linkbtn" title={tr('Apri il progetto')} onClick={() => navigate(`/projects/${r.project_id}`)}>{r.project_name || r.project_code || tr('Progetto')}{r.project_code && r.project_name && <div className="cp-muted">{r.project_code}</div>}</button>
                      : '—'}</td>
                    <td className="num cp-price-strong">{r.offer_id
                      ? <button className="cp-linkbtn" title={tr('Apri l\'offerta')} onClick={() => navigate(`/offers/${r.offer_id}`)}>{fmtPrice(r.price)}</button>
                      : <InvoiceLink id={r.invoice_id}>{fmtPrice(r.price)}</InvoiceLink>}</td>
                    <td className="num">{r.supplier_price != null ? fmtPrice(r.supplier_price) : '—'}</td>
                    <td className="num">{discountOf(r.price, r.supplier_price)}</td>
                    <td className="nowrap">{r.offer_id
                      ? <>
                          <button className="cp-linkbtn" title={tr('Apri l\'offerta')} onClick={() => navigate(`/offers/${r.offer_id}`)}>{tr('Offerta')}</button>
                          {r.invoiced?.length > 0 && (
                            <div className="cp-invoiced">✓ {tr('fatturata')}{' '}
                              {r.invoiced.slice(0, 3).map((f: any, k: number) => (
                                <span key={f.id || k}>{k > 0 && ', '}<InvoiceLink id={f.id}>{f.number ? tr('n. {n}', { n: f.number }) : fmtDate(f.date)}</InvoiceLink></span>
                              ))}
                              {r.invoiced.length > 3 && ` +${r.invoiced.length - 3}`}
                            </div>
                          )}
                        </>
                      : <InvoiceLink id={r.invoice_id}>{r.invoice_number ? tr('n. {n}', { n: r.invoice_number }) : '—'}</InvoiceLink>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )} />

          {byKind.net_price.length > 0 && <h3 className="cp-block-title">{tr('Dagli Excel caricati')}</h3>}
        </>
      )}

      {tab === 'net_price' && byKind.net_price.length > 0 && (
        <SupplierGroups rows={visible(byKind.net_price)} empty={tr('Nessun listino netto per questo cliente.')} render={(rows) => (
          <table className="cp-table cp-table-card">
            <thead>
              <tr><th>{tr('Serie')}</th><th>{tr('Articolo')}</th><th>{tr('Finitura')}</th><th>{tr('Formato')}</th><th>{tr('Spess.')}</th><th className="num">{tr('Prezzo netto')}</th><th className="num">{tr('Speciale')}</th><th>{tr('Data')}</th><th>{tr('Note')}</th>{canEdit && <th />}</tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="cp-strong">{r.series || '—'}</td>
                  <td>{r.article || '—'}<div><PriceTypeBadge type={r.price_type} /></div></td>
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
        <div className="cp-app-block">
          <section className="cp-group">
            <div className="cp-group-head">
              <h3>{tr('Offerte')}</h3>
              <span className="cp-muted">{tr('dalla sezione Offerte')} · {shownOffers.length}</span>
            </div>
            {shownOffers.length === 0 ? <div className="cp-empty cp-empty-sm">{tr('Nessuna offerta registrata per questo cliente.')}</div> : (
              <div className="cp-table-wrap">
                <table className="cp-table cp-table-card cp-table-click">
                  <thead><tr><th>{tr('Data')}</th><th>{tr('Fornitore')}</th><th>{tr('Articoli')}</th><th>{tr('Progetto')}</th><th>{tr('Stato')}</th><th>{tr('Valida fino al')}</th><th className="num">{tr('Totale')}</th></tr></thead>
                  <tbody>
                    {shownOffers.map(o => {
                      const items = (o.items || []).map((i: any) => [i.serie, i.articolo, i.formato].filter(Boolean).join(' ')).filter(Boolean);
                      return (
                        <tr key={o.id} onClick={() => navigate(`/offers/${o.id}`)}>
                          <td className="nowrap">{fmtDate(String(o.offer_date || '').slice(0, 10))}</td>
                          <td className="cp-strong">{o.company?.name || '—'}</td>
                          <td className="cp-wrap">{items.length ? `${items.slice(0, 3).join(', ')}${items.length > 3 ? ` +${items.length - 3}` : ''}` : <span className="cp-muted">—</span>}
                            <div>{[...new Set((o.items || []).map((i: any) => offerItemPriceType(i)))].map(t => <PriceTypeBadge key={t as string} type={t as string} style={{ marginRight: 4 }} />)}</div></td>
                          <td>{o.project?.project_name || (o.items || []).map((i: any) => i.progetto_nome).find(Boolean) || '—'}</td>
                          <td><span className={`cp-badge cp-status-${o.status}`}>{OFFER_STATUS[o.status] ? tr(OFFER_STATUS[o.status]) : o.status}</span></td>
                          <td className="nowrap">{fmtDate(String(o.valid_until || '').slice(0, 10))}</td>
                          <td className="num cp-price-strong">{fmtMoney(o.total_amount, o.currency)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="cp-group">
            <div className="cp-group-head">
              <h3>{tr('Progetti')}</h3>
              <span className="cp-muted">{tr('dalla sezione Progetti')} · {shownProjects.length}</span>
            </div>
            {shownProjects.length === 0 ? <div className="cp-empty cp-empty-sm">{tr('Nessun progetto registrato per questo cliente.')}</div> : (
              <div className="cp-table-wrap">
                <table className="cp-table cp-table-card cp-table-click">
                  <thead><tr><th>{tr('Codice')}</th><th>{tr('Progetto')}</th><th>{tr('Fornitore')}</th><th>{tr('Registrato il')}</th><th>{tr('Stato')}</th><th>{tr('Materiale')}</th><th className="num">{tr('Valore')}</th></tr></thead>
                  <tbody>
                    {shownProjects.map(p => (
                      <tr key={p.id} onClick={() => navigate(`/projects/${p.id}`)}>
                        <td className="nowrap">{p.project_code || `#${p.project_number}`}</td>
                        <td className="cp-strong">{p.project_name || '—'}{p.role && <div className="cp-muted">{tr(p.role)}</div>}</td>
                        <td>{p.supplier?.name || '—'}</td>
                        <td className="nowrap">{fmtDate(String(p.registration_date || '').slice(0, 10))}</td>
                        <td><span className={`cp-badge cp-pstatus-${p.status}`}>{PROJECT_STATUS[p.status] ? tr(PROJECT_STATUS[p.status]) : p.status || '—'}</span></td>
                        <td className="cp-wrap">{[p.item, p.quantity].filter(Boolean).join(' · ') || '—'}</td>
                        <td className="num cp-price-strong">{p.project_value != null ? fmtMoney(p.project_value) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {byKind.offer.length > 0 && <h3 className="cp-block-title">{tr('Dagli Excel caricati')}</h3>}
        {byKind.offer.length > 0 && <SupplierGroups rows={visible(byKind.offer).sort((a, b) => (b.date || '').localeCompare(a.date || ''))} empty={tr('Nessuna riga corrisponde al filtro.')} render={(rows) => (
          <table className="cp-table cp-table-card">
            <thead>
              <tr><th>{tr('Data')}</th><th>{tr('Serie')}</th><th>{tr('Articolo')}</th><th>{tr('Finitura')}</th><th>{tr('Formato')}</th><th>{tr('Spess.')}</th><th className="num">{tr('Prezzo')}</th><th>{tr('Quantità')}</th><th className="num">{tr('Totale')}</th><th>{tr('Tipo')}</th><th>{tr('Progetto')}</th><th>{tr('Consegna')}</th><th>{tr('Note')}</th>{canEdit && <th />}</tr>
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
                  <td className="num cp-price-strong">{fmtPrice(r.price)}{r.project_price != null && <div className="cp-muted">{tr('speciale {price}', { price: fmtPrice(r.project_price) })}</div>}</td>
                  <td className="nowrap">{r.quantity_text || '—'}</td>
                  <td className="num">{r.total_amount != null ? fmtPrice(r.total_amount) : '—'}</td>
                  <td><PriceTypeBadge type={r.price_type} />{/^QUOTAZ/i.test(r.price_source || '') && <div className="cp-muted">{tr('quotazione')}</div>}</td>
                  <td>{r.project_name || '—'}{(r.project_number || r.project_phase) && <div className="cp-muted">{[r.project_number && tr('n. {n}', { n: r.project_number }), r.project_phase].filter(Boolean).join(' · ')}</div>}</td>
                  <td className="nowrap">{fmtDate(r.delivery_date)}</td>
                  <td className="cp-wrap">{r.notes || ''}</td>
                  {canEdit && <td className="cp-actions"><RowActions onEdit={() => setEditing(r)} onDelete={() => removeItem(r)} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )} />}
        </div>
      )}

      {tab === 'cited' && (
        <SupplierGroups rows={visible(byKind.cited).sort((a, b) => (b.date || '').localeCompare(a.date || ''))} empty={tr('Nessun prezzo citato nei testi.')} render={(rows) => (
          <table className="cp-table cp-table-card">
            <thead>
              <tr><th>{tr('Data')}</th><th className="num">{tr('Prezzo')}</th><th>{tr('Testo originale')}</th><th>{tr('Fonte')}</th>{canEdit && <th />}</tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="nowrap">{fmtDate(r.date)}</td>
                  <td className="num cp-price-strong">{fmtPrice(r.price)}</td>
                  <td className="cp-wrap cp-cited">{[r.series, r.article, r.finish, r.size].filter(Boolean).length > 0 && <div className="cp-strong">{[r.series, r.article, r.finish, r.size].filter(Boolean).join(' · ')}</div>}{r.notes || '—'}</td>
                  <td className="nowrap"><span className="cp-badge cp-badge-cited">{sourceLabel(r)}</span></td>
                  {canEdit && <td className="cp-actions"><RowActions onEdit={() => setEditing(r)} onDelete={() => removeItem(r)} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        )} />
      )}

      {tab === 'notes' && (() => {
        const noteWords = words;
        const kinds = Object.keys(NOTE_KIND_LABELS).filter(k => card.notes.some(n => (NOTE_KIND_LABELS[n.kind] ? n.kind : 'other') === k));
        const noteSuppliers = [...new Set(card.notes.map(n => n.company_name || n.supplier_name).filter(Boolean))].sort() as string[];
        const list = card.notes.filter(n => (!noteKind || (NOTE_KIND_LABELS[n.kind] ? n.kind : 'other') === noteKind)
          && (!supplier || (n.company_name || n.supplier_name) === supplier)
          && (!noteWords.length || noteWords.every(w => `${n.title} ${n.content}`.toLowerCase().includes(w))));
        return (
          <section className="cp-notes">
            <div className="cp-toolbar">
              <input className="cp-input cp-grow" placeholder={tr('Cerca nei testi…')} value={filter} onChange={e => setFilter(e.target.value)} />
              {canEdit && <button className="cp-btn" onClick={() => setEditingNote({ kind: noteKind || 'trip', title: '', content: '', note_date: new Date().toISOString().slice(0, 10) })}>+ {tr('Nuova nota')}</button>}
            </div>
            <div className="cp-chips">
              <button className={`cp-chip cp-chip-btn ${!noteKind ? 'active' : ''}`} onClick={() => setNoteKind('')}>{tr('Tutte')}<span className="cp-chip-n">{card.notes.length}</span></button>
              {kinds.map(k => (
                <button key={k} className={`cp-chip cp-chip-btn ${noteKind === k ? 'active' : ''}`} onClick={() => setNoteKind(noteKind === k ? '' : k)}>
                  {tr(NOTE_KIND_LABELS[k])}<span className="cp-chip-n">{card.notes.filter(n => (NOTE_KIND_LABELS[n.kind] ? n.kind : 'other') === k).length}</span>
                </button>
              ))}
            </div>
            {noteSuppliers.length > 1 && (
              <div className="cp-chips">
                <button className={`cp-chip cp-chip-btn ${!supplier ? 'active' : ''}`} onClick={() => setSupplier('')}>{tr('Tutti i brand')}</button>
                {noteSuppliers.map(s => <button key={s} className={`cp-chip cp-chip-btn ${supplier === s ? 'active' : ''}`} onClick={() => setSupplier(supplier === s ? '' : s)}>{s}</button>)}
              </div>
            )}
            {!list.length && <div className="cp-empty">{card.notes.length ? tr('Nessuna nota con questi filtri.') : tr('Nessuna relazione o nota.')}</div>}
            <div className="cp-timeline">
              {list.map(n => <NoteCard key={n.id} note={n} canEdit={canEdit} onEdit={() => setEditingNote(n)} onDelete={() => removeNote(n)} />)}
            </div>
          </section>
        );
      })()}

      {tab === 'imports' && canEdit && (
        <section className="cp-imports">
          <p className="cp-muted">{tr('Ricaricando un file della stessa scheda, le righe dei file precedenti vengono sostituite. Le righe inserite a mano restano.')}</p>
          {!card.imports.length && <div className="cp-empty">{tr('Nessun file caricato.')}</div>}
          {card.imports.map(imp => (
            <div key={imp.id} className="cp-import-row">
              <div>
                <div className="cp-strong">{imp.filename}</div>
                <div className="cp-muted">{fmtDate(imp.created_at)} · {imp.uploaded_by_name || ''} · {tr('{p} acquisti, {l} listini, {o} offerte', { p: fmtNum(imp.summary?.purchase || 0), l: fmtNum(imp.summary?.net_price || 0), o: fmtNum(imp.summary?.offer || 0) })}{imp.summary?.cited ? ', ' + tr('{n} prezzi nei testi', { n: fmtNum(imp.summary.cited) }) : ''}, {tr('{n} note', { n: fmtNum(imp.summary?.notes || 0) })}</div>
                {imp.summary?.unmatched_suppliers?.length > 0 && <div className="cp-muted">{tr('Fornitori non riconosciuti: {list}', { list: imp.summary.unmatched_suppliers.join(', ') })}</div>}
              </div>
              <button className="cp-btn cp-btn-danger" onClick={() => removeImport(imp)}>{tr('Elimina')}</button>
            </div>
          ))}
        </section>
      )}

      {editing && (
        <ItemModal
          item={editing}
          companies={companies}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); flash(tr('Riga salvata')); }}
          clientId={card.client.id}
        />
      )}
      {editingNote && (
        <NoteModal
          note={editingNote}
          companies={companies}
          onClose={() => setEditingNote(null)}
          onSaved={() => { setEditingNote(null); load(); flash(tr('Nota salvata')); }}
          clientId={card.client.id}
        />
      )}
      {importing && (
        <ImportModal
          clientId={card.client.id}
          clientName={card.client.name}
          companies={companies}
          onClose={() => setImporting(false)}
          onDone={(s) => { setImporting(false); load(); flash(tr('Importati {p} acquisti, {l} listini, {o} offerte, {c} prezzi nei testi e {n} note', { p: s.purchase, l: s.net_price, o: s.offer, c: s.cited || 0, n: s.notes })); }}
        />
      )}
    </div>
  );
};

// ---------------- pieces ----------------

/** Statistics computed from the purchases: m² and € by brand and year, m² by series. */
const Summary: React.FC<{ purchases: any[]; years: string[] }> = ({ purchases, years }) => {
  const [allSeries, setAllSeries] = useState(false);
  const data = useMemo(() => {
    const brands = new Map<string, { m2: Record<string, number>; eur: Record<string, number> }>();
    const series = new Map<string, { brand: string; series: string; m2: Record<string, number> }>();
    for (const r of purchases) {
      const b = supplierOf(r);
      if (!brands.has(b)) brands.set(b, { m2: {}, eur: {} });
      const sk = `${b}|${r.series || r.article || '—'}`;
      if (!series.has(sk)) series.set(sk, { brand: b, series: r.series || r.article || '—', m2: {} });
      for (const [y, q] of Object.entries(r.quantities || {})) {
        const n = Number(q) || 0;
        brands.get(b)!.m2[y] = (brands.get(b)!.m2[y] || 0) + n;
        if (r.price != null) brands.get(b)!.eur[y] = (brands.get(b)!.eur[y] || 0) + n * Number(r.price);
        series.get(sk)!.m2[y] = (series.get(sk)!.m2[y] || 0) + n;
      }
    }
    const total = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
    const brandRows = [...brands.entries()].map(([name, v]) => ({ name, ...v, total: total(v.m2), totalEur: total(v.eur) })).sort((a, b) => b.total - a.total);
    const sum = (key: 'm2' | 'eur') => {
      const o: Record<string, number> = {};
      brandRows.forEach(b => years.forEach(y => { o[y] = (o[y] || 0) + (b[key][y] || 0); }));
      return o;
    };
    const seriesRows = [...series.values()].map(s => ({ ...s, total: total(s.m2) })).filter(s => s.total > 0).sort((a, b) => b.total - a.total);
    return { brandRows, m2: sum('m2'), eur: sum('eur'), seriesRows };
  }, [purchases, years]);

  if (!purchases.length) return <div className="cp-empty">{tr('Nessun acquisto registrato: il riepilogo si calcola dal fatturato.')}</div>;
  const grand = Object.values(data.m2).reduce((a, b) => a + b, 0);
  const grandEur = Object.values(data.eur).reduce((a, b) => a + b, 0);
  const Var: React.FC<{ cur: number; prev?: number }> = ({ cur, prev }) => {
    const v = prev === undefined ? null : pct(cur, prev);
    if (v === null) return null;
    return <span className={`cp-var ${v > 0.5 ? 'up' : v < -0.5 ? 'down' : ''}`}>{v > 0 ? '+' : ''}{v.toFixed(1)}%</span>;
  };
  const series = allSeries ? data.seriesRows : data.seriesRows.slice(0, 12);
  const maxSeries = data.seriesRows[0]?.total || 1;

  return (
    <div className="cp-summary">
      <section className="cp-group">
        <div className="cp-group-head"><h3>{tr('m² per brand e anno')}</h3><span className="cp-muted">{tr('totale {n} m²', { n: fmtNum(Math.round(grand)) })}</span></div>
        <div className="cp-table-wrap">
          <table className="cp-table cp-table-card cp-summary-table">
            <thead><tr><th>{tr('Brand')}</th>{years.map(y => <th key={y} className="num">{y}</th>)}<th className="num">{tr('Totale')}</th><th>{tr('Quota')}</th></tr></thead>
            <tbody>
              {data.brandRows.map(b => (
                <tr key={b.name}>
                  <td className="cp-strong">{supplierLabel(b.name)}</td>
                  {years.map((y, i) => <td key={y} className="num">{b.m2[y] ? fmtNum(Math.round(b.m2[y])) : '·'}<Var cur={b.m2[y] || 0} prev={i ? b.m2[years[i - 1]] || 0 : undefined} /></td>)}
                  <td className="num cp-strong">{fmtNum(Math.round(b.total))}</td>
                  <td className="cp-share"><span style={{ width: `${grand ? (b.total / grand) * 100 : 0}%` }} /><em>{grand ? Math.round((b.total / grand) * 100) : 0}%</em></td>
                </tr>
              ))}
              <tr className="cp-total-row">
                <td>{tr('Totale')}</td>
                {years.map((y, i) => <td key={y} className="num">{fmtNum(Math.round(data.m2[y] || 0))}<Var cur={data.m2[y] || 0} prev={i ? data.m2[years[i - 1]] || 0 : undefined} /></td>)}
                <td className="num">{fmtNum(Math.round(grand))}</td><td />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="cp-group">
        <div className="cp-group-head"><h3>{tr('Valore indicativo € per brand e anno')}</h3><span className="cp-muted">{tr("m² × prezzo netto dell'articolo")}</span></div>
        <div className="cp-table-wrap">
          <table className="cp-table cp-table-card cp-summary-table">
            <thead><tr><th>{tr('Brand')}</th>{years.map(y => <th key={y} className="num">{y}</th>)}<th className="num">{tr('Totale')}</th></tr></thead>
            <tbody>
              {data.brandRows.map(b => (
                <tr key={b.name}>
                  <td className="cp-strong">{supplierLabel(b.name)}</td>
                  {years.map(y => <td key={y} className="num">{b.eur[y] ? fmtPrice(Math.round(b.eur[y])).replace(/,00(?=\D*$)/, '') : '·'}</td>)}
                  <td className="num cp-strong">{fmtPrice(Math.round(b.totalEur)).replace(/,00(?=\D*$)/, '')}</td>
                </tr>
              ))}
              <tr className="cp-total-row">
                <td>{tr('Totale')}</td>
                {years.map(y => <td key={y} className="num">{fmtPrice(Math.round(data.eur[y] || 0)).replace(/,00(?=\D*$)/, '')}</td>)}
                <td className="num">{fmtPrice(Math.round(grandEur)).replace(/,00(?=\D*$)/, '')}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="cp-group">
        <div className="cp-group-head"><h3>{tr('m² per serie')}</h3><span className="cp-muted">{tr('{n} serie', { n: data.seriesRows.length })}</span></div>
        <div className="cp-table-wrap">
          <table className="cp-table cp-table-card cp-summary-table">
            <thead><tr><th>{tr('Brand')}</th><th>{tr('Serie')}</th>{years.map(y => <th key={y} className="num">{y}</th>)}<th className="num">{tr('Totale')}</th><th /></tr></thead>
            <tbody>
              {series.map(s => (
                <tr key={`${s.brand}|${s.series}`}>
                  <td className="cp-muted">{supplierLabel(s.brand)}</td>
                  <td className="cp-strong">{s.series}</td>
                  {years.map((y, i) => <td key={y} className="num">{s.m2[y] ? fmtNum(Math.round(s.m2[y])) : '·'}<Var cur={s.m2[y] || 0} prev={i && s.m2[years[i - 1]] ? s.m2[years[i - 1]] : undefined} /></td>)}
                  <td className="num cp-strong">{fmtNum(Math.round(s.total))}</td>
                  <td className="cp-share"><span style={{ width: `${(s.total / maxSeries) * 100}%` }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.seriesRows.length > 12 && <button className="cp-linkbtn" onClick={() => setAllSeries(!allSeries)}>{allSeries ? tr('Mostra le prime 12') : tr('Mostra tutte le {n} serie', { n: data.seriesRows.length })}</button>}
      </section>
    </div>
  );
};

/* Retail price history: consecutive invoices at the same price form one period
   (first and last invoice at that price), newest period first. */
function pricePeriods(history: any[]) {
  const out: any[] = [];
  for (const h of [...history].filter(h => h.price != null).reverse()) { // oldest first
    const last = out[out.length - 1];
    if (last && Math.abs(Number(last.price) - Number(h.price)) <= 0.005) {
      Object.assign(last, { last_date: h.date, last_invoice_id: h.invoice_id, last_invoice_number: h.invoice_number, invoices: last.invoices + 1 });
    } else {
      out.push({ price: Number(h.price), first_date: h.date, last_date: h.date, first_invoice_id: h.invoice_id, first_invoice_number: h.invoice_number,
        last_invoice_id: h.invoice_id, last_invoice_number: h.invoice_number, invoices: 1 });
    }
  }
  return out.reverse();
}

const CurrentRow: React.FC<{ cp: CurrentPrice }> = ({ cp }) => {
  const [open, setOpen] = useState(false);
  const r = cp.current;
  const details = [r.offer_type, r.project_name, r.quantity_text].filter(Boolean).join(' · ');
  return (
    <>
      <tr className={cp.conflict ? 'cp-conflict' : ''} title={cp.conflict ? tr('Stessa data con prezzi diversi nelle fonti: verificare') : undefined}>
        <td className="cp-strong">{r.series || '—'}</td>
        <td>{r.article || '—'}</td>
        <td>{r.finish || '—'}</td>
        <td className="nowrap">{r.size || '—'}</td>
        <td className="nowrap">{r.thickness || '—'}</td>
        <td className="num cp-price-strong">{fmtPrice(r.price)}</td>
        <td className="num">{r.project_price != null ? fmtPrice(r.project_price) : ''}</td>
        <td className="nowrap">{fmtDate(r.date)}</td>
        <td><span className={`cp-badge cp-badge-${r.kind}`}>{sourceLabel(r)}</span><div><PriceTypeBadge type={r.price_type} promo={r.promo_name} /></div></td>
        <td className="cp-wrap">{details}{r.notes && <div className="cp-muted cp-note-inline" title={r.notes}>{r.notes}</div>}</td>
        <td className="nowrap">{cp.others.length ? <button className="cp-linkbtn" onClick={() => setOpen(!open)}>{open ? tr('Chiudi') : cp.others.length === 1 ? tr('1 altro') : tr('{n} altri', { n: cp.others.length })}</button> : <span className="cp-muted">—</span>}</td>
      </tr>
      {open && cp.others.map(o => (
        <tr key={o.id} className="cp-history-row">
          <td colSpan={5} className="cp-muted">{[o.series, o.article, o.finish, o.size].filter(Boolean).join(' · ')}</td>
          <td className="num">{fmtPrice(o.price)}</td>
          <td className="num">{o.project_price != null ? fmtPrice(o.project_price) : ''}</td>
          <td className="nowrap">{fmtDate(o.date)}</td>
          <td><span className={`cp-badge cp-badge-${o.kind}`}>{sourceLabel(o)}</span> <PriceTypeBadge type={o.price_type} promo={o.promo_name} /></td>
          <td className="cp-wrap cp-muted" colSpan={2}>{[o.offer_type, o.project_name, o.quantity_text, o.notes].filter(Boolean).join(' · ')}</td>
        </tr>
      ))}
    </>
  );
};

const SupplierGroups: React.FC<{ rows: any[]; empty: string; render: (rows: any[]) => React.ReactNode }> = ({ rows, empty, render }) => {
  if (!rows.length) return <div className="cp-empty">{empty}</div>;
  return (
    <div className="cp-groups">
      {groupBySupplier(rows, supplierOf).map(([name, list]) => (
        <section key={name} className="cp-group">
          <div className="cp-group-head">
            <h3>{supplierLabel(name)}</h3>
            <span className="cp-muted">{list.length === 1 ? tr('1 riga') : tr('{n} righe', { n: list.length })}</span>
          </div>
          <div className="cp-table-wrap">{render(list)}</div>
        </section>
      ))}
    </div>
  );
};

const RowActions: React.FC<{ onEdit: () => void; onDelete: () => void }> = ({ onEdit, onDelete }) => (
  <span className="cp-row-actions">
    <button onClick={onEdit} title={tr('Modifica')} aria-label={tr('Modifica')}>✎</button>
    <button onClick={onDelete} title={tr('Elimina')} aria-label={tr('Elimina')}>✕</button>
  </span>
);

const NoteCard: React.FC<{ note: any; canEdit: boolean; onEdit: () => void; onDelete: () => void }> = ({ note, canEdit, onEdit, onDelete }) => {
  const [open, setOpen] = useState(false);
  const long = note.content.length > 600;
  return (
    <article className={`cp-note cp-note-${note.kind}`}>
      <header>
        <div>
          <div className="cp-note-meta">
            {note.note_date && <time>{fmtDate(note.note_date)}</time>}
            <span className={`cp-badge cp-badge-note`}>{NOTE_KIND_LABELS[note.kind] ? tr(NOTE_KIND_LABELS[note.kind]) : tr('Note')}</span>
            {(note.company_name || note.supplier_name) && <span className="cp-chip">{note.company_name || note.supplier_name}</span>}
          </div>
          <h4>{note.title}</h4>
        </div>
        {canEdit && <RowActions onEdit={onEdit} onDelete={onDelete} />}
      </header>
      <pre className={`cp-note-text ${long && !open ? 'clamped' : ''}`}>{note.content}</pre>
      {long && <button className="cp-linkbtn" onClick={() => setOpen(!open)}>{open ? tr('Mostra meno') : tr('Mostra tutto')}</button>}
    </article>
  );
};

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }> = ({ title, onClose, children, wide }) => (
  <div className="cp-modal-backdrop" onClick={onClose}>
    <div className={`cp-modal ${wide ? 'wide' : ''}`} onClick={e => e.stopPropagation()} role="dialog" aria-label={title}>
      <header><h2>{title}</h2><button onClick={onClose} aria-label={tr('Chiudi')}>✕</button></header>
      {children}
    </div>
  </div>
);

const Field: React.FC<{ label: string; children: React.ReactNode; wide?: boolean }> = ({ label, children, wide }) => (
  <label className={`cp-field ${wide ? 'wide' : ''}`}><span>{label}</span>{children}</label>
);

const ItemModal: React.FC<{ item: any; companies: { id: string; name: string }[]; clientId: string; onClose: () => void; onSaved: () => void }> = ({ item, companies, clientId, onClose, onSaved }) => {
  // A row written by hand is "Standard retail" unless chosen otherwise
  const [f, setF] = useState<any>({ price_type: 'retail', ...item, quantities: { ...(item.quantities || {}) } });
  const [newYear, setNewYear] = useState(String(new Date().getFullYear()));
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const save = async () => {
    setSaving(true); setErr('');
    try {
      const body: any = {};
      for (const k of ['kind', 'company_id', 'series', 'article', 'finish', 'size', 'thickness', 'article_code', 'price_source', 'price', 'project_price', 'unit', 'date',
        'quantities', 'quantity_text', 'total_amount', 'offer_type', 'price_type', 'project_name', 'project_number', 'project_phase', 'delivery_date', 'notes']) {
        if (f[k] !== undefined) body[k] = f[k];
      }
      if (!f.company_id && f.supplier_name && !item.id) body.supplier_name = f.supplier_name;
      const r = await apiService.saveCustomerPriceItem(clientId, body, item.id);
      if (!r.success) throw new Error(r.error);
      onSaved();
    } catch (e: any) {
      setErr(e?.response?.data?.error || e.message || tr('Errore'));
    } finally { setSaving(false); }
  };

  const years = Object.keys(f.quantities || {}).sort();
  return (
    <Modal title={item.id ? tr('Modifica riga') : tr('Nuova riga')} onClose={onClose} wide>
      <div className="cp-form">
        <Field label={tr('Tipo')}>
          <select value={f.kind} onChange={set('kind')}>
            <option value="purchase">{tr(KIND_LABELS.purchase)}</option>
            <option value="net_price">{tr(KIND_LABELS.net_price)}</option>
            <option value="offer">{tr(KIND_LABELS.offer)}</option>
            <option value="cited">{tr(KIND_LABELS.cited)}</option>
          </select>
        </Field>
        <Field label={tr('Fornitore')}>
          <select value={f.company_id || ''} onChange={set('company_id')}>
            <option value="">{f.supplier_name && !f.company_id ? tr('{name} (non collegato)', { name: f.supplier_name }) : '—'}</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={tr('Serie')}><input value={f.series || ''} onChange={set('series')} /></Field>
        <Field label={tr('Articolo / colore')}><input value={f.article || ''} onChange={set('article')} /></Field>
        <Field label={tr('Finitura')}><input value={f.finish || ''} onChange={set('finish')} /></Field>
        <Field label={tr('Formato')}><input value={f.size || ''} onChange={set('size')} placeholder="60x120" /></Field>
        <Field label={tr('Spessore')}><input value={f.thickness || ''} onChange={set('thickness')} placeholder="9 mm" /></Field>
        <Field label={tr('Codice articolo')}><input value={f.article_code || ''} onChange={set('article_code')} /></Field>
        <Field label={tr('Unità')}><input value={f.unit || ''} onChange={set('unit')} placeholder="m2" /></Field>
        <Field label={tr('Prezzo €')}><input inputMode="decimal" value={f.price ?? ''} onChange={set('price')} /></Field>
        <Field label={tr('Tipo di prezzo')}><PriceTypeSelect value={f.price_type || ''} onChange={v => setF({ ...f, price_type: v })} /></Field>
        <Field label={tr('Prezzo speciale / progetto €')}><input inputMode="decimal" value={f.project_price ?? ''} onChange={set('project_price')} /></Field>
        <Field label={f.kind === 'purchase' ? tr('Data ultimo prezzo') : tr('Data')}><input type="date" value={f.date || ''} onChange={set('date')} /></Field>

        {f.kind === 'purchase' && (
          <div className="cp-field wide">
            <span>{tr('Quantità per anno')}</span>
            <div className="cp-years">
              {years.map(y => (
                <label key={y} className="cp-year-input">{y}
                  <input inputMode="decimal" value={f.quantities[y] ?? ''} onChange={e => setF({ ...f, quantities: { ...f.quantities, [y]: e.target.value } })} />
                </label>
              ))}
              <span className="cp-year-add">
                <input value={newYear} onChange={e => setNewYear(e.target.value)} maxLength={4} />
                <button type="button" className="cp-btn" onClick={() => /^\d{4}$/.test(newYear) && !f.quantities[newYear] && setF({ ...f, quantities: { ...f.quantities, [newYear]: '' } })}>+ {tr('anno')}</button>
              </span>
            </div>
          </div>
        )}

        {f.kind === 'offer' && (
          <>
            <Field label={tr('Fonte')}>
              <select value={/^QUOTAZ/i.test(f.price_source || '') ? 'QUOTAZIONE' : 'OFFERTA'} onChange={e => setF({ ...f, price_source: e.target.value })}>
                <option value="OFFERTA">{tr('Offerta')}</option>
                <option value="QUOTAZIONE">{tr('Quotazione')}</option>
              </select>
            </Field>
            <Field label={tr('Quantità')}><input value={f.quantity_text || ''} onChange={set('quantity_text')} placeholder="8000 m2" /></Field>
            <Field label={tr('Totale €')}><input inputMode="decimal" value={f.total_amount ?? ''} onChange={set('total_amount')} /></Field>
            <Field label={tr('Progetto')}><input value={f.project_name || ''} onChange={set('project_name')} /></Field>
            <Field label={tr('N. progetto')}><input value={f.project_number || ''} onChange={set('project_number')} /></Field>
            <Field label={tr('Fase')}><input value={f.project_phase || ''} onChange={set('project_phase')} /></Field>
            <Field label={tr('Consegna prevista')}><input type="date" value={f.delivery_date || ''} onChange={set('delivery_date')} /></Field>
          </>
        )}
        <Field label={f.kind === 'cited' ? tr('Testo originale') : tr('Note')} wide><textarea rows={f.kind === 'cited' ? 4 : 2} value={f.notes || ''} onChange={set('notes')} /></Field>
      </div>
      {err && <div className="cp-alert">{err}</div>}
      <footer className="cp-modal-foot">
        <button className="cp-btn" onClick={onClose}>{tr('Annulla')}</button>
        <button className="cp-btn cp-btn-primary" onClick={save} disabled={saving}>{saving ? tr('Salvataggio…') : tr('Salva')}</button>
      </footer>
    </Modal>
  );
};

const NoteModal: React.FC<{ note: any; companies: { id: string; name: string }[]; clientId: string; onClose: () => void; onSaved: () => void }> = ({ note, companies, clientId, onClose, onSaved }) => {
  const [f, setF] = useState<any>({ ...note });
  const [err, setErr] = useState('');
  const save = async () => {
    try {
      const r = await apiService.saveCustomerPriceNote(clientId, { kind: f.kind, title: f.title, content: f.content, company_id: f.company_id || null, note_date: f.note_date || null }, note.id);
      if (!r.success) throw new Error(r.error);
      onSaved();
    } catch (e: any) { setErr(e?.response?.data?.error || e.message || tr('Errore')); }
  };
  return (
    <Modal title={note.id ? tr('Modifica nota') : tr('Nuova nota')} onClose={onClose} wide>
      <div className="cp-form">
        <Field label={tr('Tipo')}>
          <select value={f.kind} onChange={e => setF({ ...f, kind: e.target.value })}>
            {Object.entries(NOTE_KIND_LABELS).map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}
          </select>
        </Field>
        <Field label={tr('Fornitore')}>
          <select value={f.company_id || ''} onChange={e => setF({ ...f, company_id: e.target.value })}>
            <option value="">—</option>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label={tr('Data')}><input type="date" value={f.note_date || ''} onChange={e => setF({ ...f, note_date: e.target.value })} /></Field>
        <Field label={tr('Titolo')} wide><input value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></Field>
        <Field label={tr('Testo')} wide><textarea rows={12} value={f.content} onChange={e => setF({ ...f, content: e.target.value })} /></Field>
      </div>
      {err && <div className="cp-alert">{err}</div>}
      <footer className="cp-modal-foot">
        <button className="cp-btn" onClick={onClose}>{tr('Annulla')}</button>
        <button className="cp-btn cp-btn-primary" onClick={save}>{tr('Salva')}</button>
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
      setSheets(new Set(r.data.sheets.filter((s: any) => s.type !== 'empty' && s.type !== 'skipped').map((s: any) => s.name)));
      setMap(Object.fromEntries(r.data.suppliers.map((s: any) => [s.name, s.company_id || ''])));
    } catch (e: any) { setErr(e?.response?.data?.error || e.message || tr('File non leggibile')); }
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
    } catch (e: any) { setErr(e?.response?.data?.error || e.message || tr('Importazione non riuscita')); }
    finally { setBusy(false); }
  };

  const toggle = (name: string) => { const s = new Set(sheets); s.has(name) ? s.delete(name) : s.add(name); setSheets(s); };
  const usedSuppliers = preview ? preview.suppliers : [];

  return (
    <Modal title={`${tr('Carica Excel')} · ${clientName}`} onClose={onClose} wide>
      {!preview && (
        <div className="cp-drop" onClick={() => input.current?.click()}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) choose(f); }}>
          <input ref={input} type="file" accept=".xlsx,.xlsm,.xls" hidden onChange={e => e.target.files?.[0] && choose(e.target.files[0])} />
          <strong>{busy ? tr('Lettura del file…') : tr('Trascina qui il file Excel del cliente o clicca per sceglierlo')}</strong>
          <span className="cp-muted">{tr('Modello scheda cliente: ANAGRAFICA, FATTURATO, PREZZI <brand>, PROGETTI, VIAGGI, QUOTAZIONI, CAMPIONI, CONTESTAZIONI, CONDIZIONI, NOTE. Si leggono anche file liberi (FATTURATO, LISTINO …, OFFERTE …).')}</span>
        </div>
      )}
      {preview && (
        <div className="cp-import">
          <div className="cp-stats cp-stats-sm">
            <div className="cp-stat"><span>{tr('Acquistato')}</span><strong>{preview.totals.purchase}</strong></div>
            <div className="cp-stat"><span>{tr('Listini netti')}</span><strong>{preview.totals.net_price}</strong></div>
            <div className="cp-stat"><span>{tr('Offerte')}</span><strong>{preview.totals.offer}</strong></div>
            {preview.totals.cited > 0 && <div className="cp-stat"><span>{tr('Prezzi nei testi')}</span><strong>{preview.totals.cited}</strong></div>}
            <div className="cp-stat"><span>{tr('Note')}</span><strong>{preview.totals.notes}</strong></div>
          </div>
          {preview.format === 'card' && <p className="cp-ok">{tr('File riconosciuto: modello scheda cliente.')}</p>}
          <h3>{tr('Fogli da importare')}</h3>
          <div className="cp-sheet-list">
            {preview.sheets.map((s: any) => (s.type === 'empty' || s.type === 'skipped') ? (
              <div key={s.name} className="cp-sheet cp-sheet-off">
                <span />
                <span className="cp-strong">{s.name}</span>
                <span className="cp-muted">{s.label || tr('Vuoto')}</span>
              </div>
            ) : (
              <label key={s.name} className="cp-sheet">
                <input type="checkbox" checked={sheets.has(s.name)} onChange={() => toggle(s.name)} />
                <span className="cp-strong">{s.name}</span>
                <span className="cp-muted">{s.label || (s.type === 'items' ? `${SHEET_TYPE[s.kind] ? tr(SHEET_TYPE[s.kind]) : s.kind} · ${tr('{n} righe', { n: s.rows })}${s.notes ? ' + ' + tr('note') : ''}` : tr('Nota di testo'))}</span>
              </label>
            ))}
          </div>
          <h3>{tr('Fornitori')}</h3>
          <p className="cp-muted">{tr("Collega i nomi scritti nel file ai fornitori dell'app. Quelli lasciati vuoti restano col nome del file.")}</p>
          <div className="cp-supplier-map">
            {usedSuppliers.map((s: any) => (
              <label key={s.name} className="cp-map-row">
                <span>{s.name}</span>
                <select className="cp-input" value={map[s.name] || ''} onChange={e => setMap({ ...map, [s.name]: e.target.value })}>
                  <option value="">— {tr('non collegato')} —</option>
                  {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            ))}
          </div>
          {(preview.existing.items > 0 || preview.existing.notes > 0) && (
            <label className="cp-check">
              <input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} />
              {tr('Sostituisci i dati dei file caricati prima ({items} righe, {notes} note). Le righe inserite a mano restano.', { items: preview.existing.items, notes: preview.existing.notes })}
            </label>
          )}
        </div>
      )}
      {err && <div className="cp-alert">{err}</div>}
      <footer className="cp-modal-foot">
        <button className="cp-btn" onClick={onClose}>{tr('Annulla')}</button>
        {preview && <button className="cp-btn cp-btn-primary" onClick={run} disabled={busy || !sheets.size}>{busy ? tr('Importazione…') : tr('Importa')}</button>}
      </footer>
    </Modal>
  );
};

export default CustomerPriceCard;
