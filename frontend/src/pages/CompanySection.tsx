import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { GeneralConditionsPanel } from '../components/GeneralConditionsPanel';
import { CompanyExclusives } from '../components/CompanyExclusives';
import { LifecycleBadge } from '../utils/articleLifecycle';
import { canViewRevenue, SECTION_ACCENT } from './ClientSection';
import { fmtNum } from '../utils/numberFormat';
import { tr } from '../i18n';
import '../styles/ProjectDetail.css';
import '../styles/ClientDetail.css';
import '../styles/Exclusives.css';
import '../styles/restyle/ClientSection.css';

/**
 * One section of the supplier card ("Clienti", "Listino", "Documenti",
 * "Eliminazioni", "Condizioni ed esclusive", "Offerte per cliente").
 * A statistics group shows the data of its member companies too.
 */
export const COMPANY_SECTIONS: { key: string; title: string; sub: string; revenue?: boolean }[] = [
  { key: 'clienti', title: 'Clienti associati', sub: 'Clienti collegati e rapporto con ognuno' },
  { key: 'condizioni', title: 'Condizioni generali ed esclusive', sub: 'Quotazioni generali e serie concesse' },
  { key: 'offerte', title: 'Offerte per cliente', sub: 'Offerte individuali divise per cliente' },
  { key: 'listino', title: 'Listino', sub: 'Listini caricati', revenue: true },
  { key: 'eliminazioni', title: 'Eliminazioni', sub: 'Articoli in uscita o eliminati, per anno' },
  { key: 'documenti', title: 'Documenti', sub: 'File di incontri, report, progetti e offerte' },
];

const fmtDate = (d?: string | null) => {
  if (!d) return '-';
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : new Date(d).toLocaleDateString('it-IT');
};
const fmtMoney = (v: any, cur?: string) => (v == null || v === '' ? '-' : `${cur || '€'} ${fmtNum(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const OFFER_STATUS: Record<string, string> = { draft: 'Bozza', sent: 'Inviata', accepted: 'Accettata', rejected: 'Rifiutata', expired: 'Scaduta' };
const DOC_SOURCE: Record<string, string> = { company_visit: 'Incontro azienda', report: 'Report visita', project: 'Progetto', offer: 'Offerta' };
const DOC_LINK: Record<string, string> = { company_visit: '/company-visits/', report: '/visits/', project: '/projects/', offer: '/offers/' };
const listOf = (r: any) => (Array.isArray(r?.data) ? r.data : []);
const norm = (s: any) => String(s || '').toLowerCase();

const Row: React.FC<{ title: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; onClick?: () => void }> = ({ title, sub, right, onClick }) => (
  <div className={`pd-row cs-row${onClick ? '' : ' pd-row-static'}`} onClick={onClick}>
    <div className="cs-row-main">
      <strong>{title}</strong>
      {sub && <small>{sub}</small>}
    </div>
    {right && <span className="pd-row-amount">{right}</span>}
  </div>
);

export const CompanySection: React.FC = () => {
  const { id, section } = useParams<{ id: string; section: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const meta = COMPANY_SECTIONS.find(s => s.key === section);
  const revenue = canViewRevenue(user);

  const [company, setCompany] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [terms, setTerms] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!id || !meta) return;
    let alive = true;
    (async () => {
      setLoading(true); setError(''); setRows([]); setSearch('');
      try {
        const c = await apiService.getCompany(id);
        const comp = c.success ? c.data : null;
        if (alive) setCompany(comp);
        const ids: string[] = [...new Set([id, ...((comp?.group_members as string[]) || [])])];
        let data: any[] = [];
        if (section === 'clienti') {
          const [cl, t] = await Promise.all([apiService.getClients(), apiService.getCompanyTerms(id).catch(() => null)]);
          data = listOf(cl).filter((x: any) => (x.clientCompanies || []).some((cc: any) => ids.includes(cc.company_id)))
            .sort((a: any, b: any) => String(a.name).localeCompare(String(b.name)));
          if (alive) setTerms(t?.data?.terms || []);
        } else if (section === 'offerte') {
          const lists = await Promise.all(ids.map(cid => apiService.getOffers({ company_id: cid }).then(listOf).catch(() => [])));
          data = [...new Map(lists.flat().map((o: any) => [o.id, o])).values()]
            .sort((a: any, b: any) => String(b.offer_date).localeCompare(String(a.offer_date)));
        } else if (section === 'listino') {
          if (revenue) {
            const lists = await Promise.all(ids.map(cid => apiService.getPriceLists(cid).then(listOf).catch(() => [])));
            data = [...new Map(lists.flat().filter((p: any) => ids.includes(p.company_id)).map((p: any) => [p.id, p])).values()]
              .sort((a: any, b: any) => String(b.valid_from || b.created_at).localeCompare(String(a.valid_from || a.created_at)));
          }
        } else if (section === 'eliminazioni') {
          data = listOf(await apiService.getArticleEliminations(id));
        } else if (section === 'documenti') {
          data = listOf(await apiService.getCompanyDocuments(id));
        }
        if (alive) setRows(data);
      } catch (e: any) {
        if (alive) setError(e?.response?.data?.error || e.message || tr('Errore nel caricamento'));
      } finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [id, section]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const q = norm(search).trim();
    if (!q) return rows;
    return rows.filter(r => [r.name, r.city, r.country, r.client?.name, r.code, r.description, r.filename, r.client_name, r.company_name]
      .some(v => norm(v).includes(q)));
  }, [rows, search]);

  const download = async (p: any) => {
    try {
      const r = await apiService.getPriceListDownloadUrl(p.id);
      if (r?.data?.url) window.open(r.data.url, '_blank');
    } catch (e: any) { setError(e?.response?.data?.error || e.message); }
  };

  if (!meta) return <div className="pd-page cs-page"><div className="cd-loading">{tr('Sezione non trovata')}</div></div>;

  const renderList = () => {
    if (section === 'condizioni') {
      return <>
        <section className="pd-panel cs-panel"><GeneralConditionsPanel companyIds={[id!]} editable title={tr('Condizioni generali')} /></section>
        <CompanyExclusives companyId={id!} />
      </>;
    }
    if (loading) return <div className="cd-empty">{tr('Caricamento…')}</div>;
    if (section === 'listino' && !revenue) return <div className="cd-empty">{tr('I listini sono visibili solo a chi ha accesso al fatturato.')}</div>;
    if (!shown.length) return <div className="cd-empty">{search ? tr('Nessun risultato.') : tr('Nessun elemento.')}</div>;

    switch (section) {
      case 'clienti': {
        const relation = new Map(terms.map(t => [t.client_id, t]));
        return <div className="pd-list">{shown.map(c => {
          const t = relation.get(c.id);
          return (
            <Row key={c.id} onClick={() => navigate(`/clients/${c.id}`)}
              title={c.name}
              sub={[c.city, c.country, t?.territory].filter(Boolean).join(' · ') || '-'}
              right={<>{t?.exclusivity ? <span className={`ex-badge ${t.exclusivity}`}>{t.exclusivity === 'esclusiva' ? tr('Esclusiva') : tr('Non esclusiva')}</span> : null}<span className="pd-row-go">›</span></>} />
          );
        })}</div>;
      }
      case 'offerte': {
        const groups = new Map<string, { name: string; list: any[] }>();
        for (const o of shown) {
          const key = o.client_id || '-';
          const g = groups.get(key) || { name: o.client?.name || tr('Senza cliente'), list: [] };
          g.list.push(o); groups.set(key, g);
        }
        return [...groups.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([cid, g]) => (
          <React.Fragment key={cid}>
            <h4 className="cs-subhead">
              {cid !== '-' ? <button className="cs-inline-link" onClick={() => navigate(`/clients/${cid}/quotazioni`)}>{g.name}</button> : g.name} ({g.list.length})
            </h4>
            <div className="pd-list">{g.list.map(o => (
              <Row key={o.id} onClick={() => navigate(`/offers/${o.id}`)}
                title={<>{fmtDate(o.offer_date)} · {OFFER_STATUS[o.status] ? tr(OFFER_STATUS[o.status]) : o.status || tr('Bozza')}</>}
                sub={<>{tr('{n} righe', { n: o.items?.length || 0 })}{o.project?.project_name ? ` · ${tr('Progetto {name}', { name: o.project.project_name })}` : ''}{o.valid_until ? ` · ${tr('valida fino al {date}', { date: fmtDate(o.valid_until) })}` : ''}{o.company_id !== id && o.company?.name ? ` · ${o.company.name}` : ''}</>}
                right={fmtMoney(o.total_amount, o.currency)} />
            ))}</div>
          </React.Fragment>
        ));
      }
      case 'listino':
        return <div className="pd-list">{shown.map(p => (
          <Row key={p.id}
            title={p.name}
            sub={<>{p.company_id !== id && p.company?.name ? `${p.company.name} · ` : ''}{p.valid_from ? tr('valido dal {date}', { date: fmtDate(p.valid_from) }) : tr('caricato il {date}', { date: fmtDate(p.created_at) })} · {tr('{n} articoli', { n: fmtNum(p.article_count || 0) })}{p.original_filename ? ` · ${p.original_filename}` : ''}</>}
            right={p.s3_key ? <button className="pd-btn pd-btn-sm" onClick={() => download(p)}>{tr('Scarica')}</button> : undefined} />
        ))}</div>;
      case 'eliminazioni': {
        const years = new Map<string, any[]>();
        for (const a of shown) {
          const y = a.elimination_year ? String(a.elimination_year) : tr('Senza anno');
          years.set(y, [...(years.get(y) || []), a]);
        }
        return [...years.entries()].map(([y, list]) => (
          <React.Fragment key={y}>
            <h4 className="cs-subhead">{y} ({list.length})</h4>
            <div className="pd-list">{list.map(a => (
              <Row key={a.id}
                title={<>{a.code}<LifecycleBadge article={a} /></>}
                sub={[a.description, a.replaced_by_code ? tr('sostituito da {code}', { code: a.replaced_by_code }) : '', a.on_request_note, a.company_id !== id ? a.company_name : ''].filter(Boolean).join(' · ') || '-'} />
            ))}</div>
          </React.Fragment>
        ));
      }
      case 'documenti':
        return <div className="pd-list">{shown.map(d => (
          <Row key={`${d.source}-${d.id}`}
            onClick={() => navigate(`${DOC_LINK[d.source] || '/visits/'}${d.parent_id}`)}
            title={d.filename}
            sub={<>{DOC_SOURCE[d.source] ? tr(DOC_SOURCE[d.source]) : d.source}{d.parent_label ? ` ${d.source === 'project' ? d.parent_label : fmtDate(d.parent_label)}` : ''}{d.client_name ? ` · ${d.client_name}` : ''}{d.company_id !== id && d.company_name ? ` · ${d.company_name}` : ''} · {tr('caricato il {date}', { date: fmtDate(d.created_at) })}{d.uploaded_by ? ` ${tr('da {name}', { name: d.uploaded_by })}` : ''}</>}
            right={<span className="pd-row-go">{tr('Apri ›')}</span>} />
        ))}</div>;
    }
    return null;
  };

  const searchable = section !== 'condizioni' && !(section === 'listino' && !revenue);

  const accent = SECTION_ACCENT[section || ''] || '#937D64';
  const count = section === 'condizioni' || loading || (section === 'listino' && !revenue) ? null : shown.length;

  return (
    <div className="pd-page cs-page" style={{ '--pd-accent': accent } as React.CSSProperties}>
      <button className="pd-back" onClick={() => navigate(`/companies/${id}`)}>← {company?.name || tr('Scheda azienda')}</button>

      <header className="pd-hero cs-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('Scheda azienda')}</span>
            {company?.name && <span className="pd-chip">{company.name}</span>}
            {count != null && <span className="pd-chip pd-chip-soft">{tr('{n} elementi', { n: count })}</span>}
          </div>
          <h1 className="pd-title">{tr(meta.title)}</h1>
          {meta.sub && <p className="pd-subtitle">{tr(meta.sub)}</p>}
        </div>
        {section === 'eliminazioni' && revenue && (
          <div className="cdx-hero-actions">
            <button className="pd-btn pd-btn-primary" onClick={() => navigate('/amministrazione/fatturato')}>{tr('Gestisci eliminazioni annuali')}</button>
          </div>
        )}
      </header>

      {error && <div className="cd-alert cd-alert-error">{error}</div>}

      {searchable && (
        <div className="cs-filter cs-filterbox">
          <input className="cs-search" value={search} placeholder={section === 'eliminazioni' ? tr('Cerca codice o descrizione') : tr('Cerca')}
            onChange={e => setSearch(e.target.value)} />
        </div>
      )}

      {section === 'condizioni' ? <div className="cs-plain">{renderList()}</div> : <section className="pd-panel cs-panel">{renderList()}</section>}
    </div>
  );
};

export default CompanySection;
