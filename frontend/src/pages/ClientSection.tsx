import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { METADATA_SECTION, decodeMetadata } from '../utils/visitMetadata';
import { SamplesPanel } from '../components/SamplesPanel';
import { ExclusivesPanel } from '../components/ExclusivesPanel';
import { GeneralConditionsPanel } from '../components/GeneralConditionsPanel';
import { fmtNum } from '../utils/numberFormat';
import { tr } from '../i18n';
import '../styles/ProjectDetail.css';
import '../styles/ClientDetail.css';
import '../styles/restyle/ClientSection.css';

/**
 * One section of the client card ("Quotazioni", "Progetti", "Situazione viaggi",
 * "Campioni", "Documenti", "Fatture"), with a filter by supplier.
 */
export const CLIENT_SECTIONS: { key: string; title: string; sub: string }[] = [
  { key: 'quotazioni', title: 'Quotazioni', sub: 'Individuali e condizioni generali' },
  { key: 'esclusive', title: 'Esclusive', sub: 'Rapporto con ogni azienda e serie concesse' },
  { key: 'progetti', title: 'Progetti', sub: 'Progetti aperti e conclusi' },
  { key: 'viaggi', title: 'Situazione viaggi', sub: 'Incontri e report' },
  { key: 'campioni', title: 'Campioni', sub: 'Richieste e invii' },
  { key: 'documenti', title: 'Documenti', sub: 'File e allegati' },
  { key: 'fatture', title: 'Fatture', sub: 'Documenti e righe acquistate' },
];

const fmtDate = (d?: string | null) => {
  if (!d) return '-';
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : new Date(d).toLocaleDateString('it-IT');
};
const fmtMoney = (v: any, cur?: string) => (v == null || v === '' ? '-' : `${cur || '€'} ${fmtNum(Number(v), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const OFFER_STATUS: Record<string, string> = { draft: 'Bozza', sent: 'Inviata', accepted: 'Accettata', rejected: 'Rifiutata', expired: 'Scaduta' };
const OPEN_PROJECT = ['ATTIVO', 'SOSPESO'];
const DOC_SOURCE: Record<string, string> = { visit: 'Incontro', report: 'Report', project: 'Progetto', offer: 'Offerta' };
const MEETING: Record<string, string> = { in_person: 'Di persona', call: 'Telefonata', video_call: 'Videochiamata' };

export const canViewRevenue = (user: any) => user?.role === 'master_admin' || (user?.role === 'admin' && !!user?.can_view_revenue);

// Accent colour of each section (Pantone palette), used for hero/panel borders
export const SECTION_ACCENT: Record<string, string> = {
  quotazioni: '#6F303A', esclusive: '#AF6047', progetti: '#A46F37', viaggi: '#94CCCF',
  campioni: '#B0AF6A', documenti: '#937D64', fatture: '#6F303A',
  clienti: '#AF6047', condizioni: '#6F303A', offerte: '#A46F37', listino: '#B0AF6A', eliminazioni: '#937D64',
};

const Row: React.FC<{ title: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; onClick?: () => void }> = ({ title, sub, right, onClick }) => (
  <div className={`pd-row cs-row${onClick ? '' : ' pd-row-static'}`} onClick={onClick}>
    <div className="cs-row-main">
      <strong>{title}</strong>
      {sub && <small>{sub}</small>}
    </div>
    {right && <span className="pd-row-amount">{right}</span>}
  </div>
);

export const ClientSection: React.FC = () => {
  const { id, section } = useParams<{ id: string; section: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin' || user?.role === 'manager';
  const meta = CLIENT_SECTIONS.find(s => s.key === section);

  const [client, setClient] = useState<any>(null);
  const [areaCompanyIds, setAreaCompanyIds] = useState<string[] | null>(null);
  const [companyFilter, setCompanyFilter] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [projects, setProjects] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openInvoice, setOpenInvoice] = useState<{ id: string; items: any[] } | null>(null);

  useEffect(() => {
    if (!id || !meta) return;
    let alive = true;
    (async () => {
      setLoading(true); setError(''); setRows([]);
      try {
        const c = await apiService.getClient(id);
        if (alive && c.success) setClient(c.data);
        if (!isAdmin) {
          try { const r = await apiService.getMyAreas(); if (alive && r.success) setAreaCompanyIds(r.data?.companies?.map((x: any) => x.id) || []); } catch {}
        }
        let data: any[] = [];
        if (section === 'quotazioni') {
          const r = await apiService.getOffers({ client_id: id });
          data = (r.data || []).sort((a: any, b: any) => String(b.offer_date).localeCompare(String(a.offer_date)));
        } else if (section === 'progetti' || section === 'campioni') {
          const r = await apiService.getProjects({ client_id: id });
          const list = Array.isArray(r.data) ? r.data : [];
          if (alive) setProjects(list);
          data = list;
          if (section === 'progetti') {
            // Also the projects where the client is the developer or the architect (invoiced to another client)
            const [dev, arch] = await Promise.all([
              apiService.getProjects({ developer_client_id: id }).catch(() => ({ data: [] } as any)),
              apiService.getProjects({ architect_client_id: id }).catch(() => ({ data: [] } as any)),
            ]);
            const seen = new Set(list.map((p: any) => p.id));
            const extra = (rows: any, role: string) => (Array.isArray(rows?.data) ? rows.data : [])
              .filter((p: any) => !seen.has(p.id) && seen.add(p.id)).map((p: any) => ({ ...p, _role: role }));
            data = [...list, ...extra(dev, 'Sviluppatore'), ...extra(arch, 'Architetto')];
          }
        } else if (section === 'viaggi') {
          const r = await apiService.getVisits({ client_id: id });
          data = (r.data || []).filter((v: any) => v.client_id === id)
            .sort((a: any, b: any) => String(b.visit_date).localeCompare(String(a.visit_date)));
        } else if (section === 'documenti') {
          const r = await apiService.getClientDocuments(id);
          data = r.data || [];
        } else if (section === 'fatture') {
          if (canViewRevenue(user)) {
            const r = await apiService.getInvoices({ client_id: id, limit: 500 });
            data = (r.data?.invoices || []).sort((a: any, b: any) => String(b.invoice_date).localeCompare(String(a.invoice_date)));
          }
        }
        if (alive) setRows(data);
      } catch (e: any) {
        if (alive) setError(e?.response?.data?.error || e.message || tr('Errore nel caricamento'));
      } finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [id, section]);

  // Supplier filter: the companies the client works with (only the user's own, for non-admins)
  const companies = useMemo(() => {
    let cc: any[] = client?.clientCompanies || [];
    if (!isAdmin && areaCompanyIds) cc = cc.filter(c => areaCompanyIds.includes(c.company_id));
    return cc.map(c => ({ id: c.company_id, name: c.company?.name || '' })).filter(c => c.name)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [client, isAdmin, areaCompanyIds]);

  const companyOf = (r: any): string[] => {
    switch (section) {
      case 'quotazioni': case 'fatture': return [r.company_id];
      case 'progetti': return [r.supplier_id];
      case 'documenti': return [r.company_id];
      case 'viaggi': return (r.reports || []).filter((x: any) => x.section !== METADATA_SECTION).map((x: any) => x.company_id);
      default: return [];
    }
  };
  const shown = useMemo(
    () => (companyFilter && section !== 'campioni' ? rows.filter(r => companyOf(r).includes(companyFilter)) : rows),
    [rows, companyFilter, section],
  );

  const toggleInvoice = async (inv: any) => {
    if (openInvoice?.id === inv.id) { setOpenInvoice(null); return; }
    try {
      const r = await apiService.getInvoice(inv.id);
      setOpenInvoice({ id: inv.id, items: r.data?.items || [] });
    } catch (e: any) { setError(e?.response?.data?.error || e.message); }
  };

  if (!meta) return <div className="pd-page cs-page"><div className="cd-loading">{tr('Sezione non trovata')}</div></div>;

  const companyName = (cid?: string) => companies.find(c => c.id === cid)?.name || '';

  const renderOffers = () => (
    <div className="pd-list">{shown.map(o => (
      <Row key={o.id} onClick={() => navigate(`/offers/${o.id}`)}
        title={<>{o.company?.name || companyName(o.company_id) || tr('Azienda')} · {fmtDate(o.offer_date)}</>}
        sub={<>{OFFER_STATUS[o.status] ? tr(OFFER_STATUS[o.status]) : o.status || tr('Bozza')} · {tr('{n} righe', { n: o.items?.length || 0 })}{o.project?.project_name ? ` · ${tr('Progetto {name}', { name: o.project.project_name })}` : ''}{o.valid_until ? ` · ${tr('valida fino al {date}', { date: fmtDate(o.valid_until) })}` : ''}</>}
        right={fmtMoney(o.total_amount, o.currency)} />
    ))}</div>
  );

  const renderList = () => {
    if (section === 'campioni') {
      return (
        <SamplesPanel
          clientId={id!}
          companies={companies}
          companyFilter={companyFilter || undefined}
          projects={projects.map(p => ({ id: p.id, company_id: p.supplier_id, label: [p.project_code, p.project_name].filter(Boolean).join(' · ') || `#${p.project_number}` }))}
        />
      );
    }
    if (section === 'esclusive') {
      return <ExclusivesPanel clientId={id!} companies={companies} companyFilter={companyFilter || undefined} />;
    }
    if (section === 'quotazioni') {
      const condIds = companyFilter ? [companyFilter] : companies.map(c => c.id);
      return <>
        <GeneralConditionsPanel companyIds={condIds} clientId={id!} />
        <div className="ex-sub"><h4>{tr('Offerte individuali')} ({shown.length})</h4></div>
        {loading ? <div className="cd-empty">{tr('Caricamento…')}</div> : !shown.length ? <div className="cd-empty">{companyFilter ? tr('Nessuna offerta per questa azienda.') : tr('Nessuna offerta.')}</div> : renderOffers()}
      </>;
    }
    if (loading) return <div className="cd-empty">{tr('Caricamento…')}</div>;
    if (section === 'fatture' && !canViewRevenue(user)) return <div className="cd-empty">{tr('Le fatture sono visibili solo a chi ha accesso al fatturato.')}</div>;
    if (!shown.length) return <div className="cd-empty">{companyFilter ? tr('Nessun elemento per questa azienda.') : tr('Nessun elemento.')}</div>;

    switch (section) {
      case 'quotazioni':
        return renderOffers();
      case 'progetti': {
        const open = shown.filter(p => OPEN_PROJECT.includes(p.status));
        const closed = shown.filter(p => !OPEN_PROJECT.includes(p.status));
        const list = (ps: any[]) => ps.map(p => (
          <Row key={p.id} onClick={() => navigate(`/projects/${p.id}`)}
            right={<span className="pd-row-go">›</span>}
            title={<>{p.project_code ? `${p.project_code} · ` : ''}{p.project_name || tr('Progetto #{n}', { n: p.project_number })}</>}
            sub={<>{p.supplier?.name || companyName(p.supplier_id)} · {p.status}{p.project_development ? ` · ${p.project_development}` : ''}{p._role ? ` · ${tr('{role}, fatturato a {client}', { role: tr(p._role), client: p.client?.name || tr('altro cliente') })}` : ''}</>} />
        ));
        return <>
          <h4 className="cs-subhead">{tr('Progetti aperti')} ({open.length})</h4>
          {open.length ? <div className="pd-list">{list(open)}</div> : <div className="cd-empty">{tr('Nessun progetto aperto.')}</div>}
          <h4 className="cs-subhead">{tr('Progetti conclusi')} ({closed.length})</h4>
          {closed.length ? <div className="pd-list">{list(closed)}</div> : <div className="cd-empty">{tr('Nessun progetto concluso.')}</div>}
        </>;
      }
      case 'viaggi':
        return <div className="pd-list">{shown.map(v => {
          const reports = (v.reports || []).filter((r: any) => r.section !== METADATA_SECTION);
          const names = [...new Set(reports.map((r: any) => r.company?.name || companyName(r.company_id)).filter(Boolean))];
          const meta = decodeMetadata(v.reports || []);
          const summary = meta?.outcome || reports.map((r: any) => String(r.content || '').replace(/<[^>]+>/g, ' ').trim()).find(Boolean) || '';
          const place = meta?.location || v.trip?.destination || '';
          return (
            <Row key={v.id} onClick={() => navigate(`/visits/${v.id}`)}
              right={<span className="pd-row-go">›</span>}
              title={<>{fmtDate(v.visit_date)} · {tr(MEETING[v.meeting_type] || 'Incontro')}{place ? ` · ${place}` : ''}{v.visited_by_user?.name ? ` · ${v.visited_by_user.name}` : ''}</>}
              sub={<>
                {v.trip ? <><button className="cs-inline-link" onClick={e => { e.stopPropagation(); navigate(`/trips/${v.trip.id}`); }}>{tr('Viaggio:')} {v.trip.name}</button> · </> : `${tr('Fuori viaggio')} · `}
                {names.length ? `${names.join(', ')} · ` : ''}{summary ? (summary.length > 160 ? summary.slice(0, 160) + '…' : summary) : tr('{n} report', { n: reports.length })}
              </>} />
          );
        })}</div>;
      case 'documenti':
        return <div className="pd-list">{shown.map(d => (
          <Row key={`${d.source}-${d.id}`}
            onClick={() => navigate(d.source === 'project' ? `/projects/${d.parent_id}` : d.source === 'offer' ? `/offers/${d.parent_id}` : `/visits/${d.parent_id}`)}
            title={d.filename}
            sub={<>{DOC_SOURCE[d.source] ? tr(DOC_SOURCE[d.source]) : d.source}{d.parent_label ? ` ${d.source === 'project' ? d.parent_label : fmtDate(d.parent_label)}` : ''}{d.company_name ? ` · ${d.company_name}` : ''} · {tr('caricato il {date}', { date: fmtDate(d.created_at) })}{d.uploaded_by ? ` ${tr('da {name}', { name: d.uploaded_by })}` : ''}</>}
            right={<span className="pd-row-go">{tr('Apri ›')}</span>} />
        ))}</div>;
      case 'fatture':
        return <div className="pd-list">{shown.map(inv => (
          <React.Fragment key={inv.id}>
            <Row onClick={() => toggleInvoice(inv)}
              title={<>{tr('N.')} {inv.invoice_number || '-'} · {fmtDate(inv.invoice_date)}</>}
              sub={<>{inv.company?.name || companyName(inv.company_id)}{inv.original_filename ? ` · ${inv.original_filename}` : ''}</>}
              right={<>{fmtMoney(inv.total_amount, inv.currency)}<span className="pd-row-go">{openInvoice?.id === inv.id ? '▾' : '▸'}</span></>} />
            {openInvoice?.id === inv.id && (
              <div className="cs-lines">
                {openInvoice.items.length === 0 ? <div className="cd-empty">{tr('Nessuna riga.')}</div> : (
                  <table>
                    <thead><tr><th>{tr('Codice')}</th><th>{tr('Descrizione')}</th><th className="num">{tr('Q.tà')}</th><th>{tr('U.M.')}</th><th className="num">{tr('Prezzo netto')}</th><th className="num">{tr('Totale')}</th></tr></thead>
                    <tbody>{openInvoice.items.map((it: any) => (
                      <tr key={it.id}>
                        <td>{it.article_code || '-'}</td><td>{it.description || '-'}{it.is_down_payment ? <span className="smp-muted"> · {tr('acconto, escluso dal totale')}</span> : null}</td>
                        <td className="num">{it.quantity != null ? fmtNum(Number(it.quantity)) : '-'}</td><td>{it.unit || ''}</td>
                        <td className="num">{it.unit_price != null ? fmtNum(Number(it.unit_price), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                        <td className="num">{it.line_total != null ? fmtNum(Number(it.line_total), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                )}
              </div>
            )}
          </React.Fragment>
        ))}</div>;
    }
    return null;
  };

  const accent = SECTION_ACCENT[section || ''] || '#937D64';
  const count = section === 'campioni' || section === 'esclusive' || loading ? null : shown.length;

  return (
    <div className="pd-page cs-page" style={{ '--pd-accent': accent } as React.CSSProperties}>
      <button className="pd-back" onClick={() => navigate(`/clients/${id}`)}>← {client?.name || tr('Scheda cliente')}</button>

      <header className="pd-hero cs-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('Scheda cliente')}</span>
            {client?.name && <span className="pd-chip">{client.name}</span>}
            {count != null && <span className="pd-chip pd-chip-soft">{tr('{n} elementi', { n: count })}</span>}
          </div>
          <h1 className="pd-title">{tr(meta.title)}</h1>
          {meta.sub && <p className="pd-subtitle">{tr(meta.sub)}</p>}
        </div>
        {(section === 'progetti' || (section === 'viaggi' && client)) && (
          <div className="cdx-hero-actions">
            {section === 'progetti' && <button className="pd-btn pd-btn-primary" onClick={() => navigate(`/projects/new?clientId=${id}&returnTo=/clients/${id}/progetti`)}>{tr('+ Nuovo progetto')}</button>}
            {section === 'viaggi' && client && <button className="pd-btn pd-btn-primary" onClick={() => navigate(`/visits/new?client=${encodeURIComponent(client.name)}&returnTo=/clients/${id}/viaggi`)}>{tr('+ Nuovo incontro')}</button>}
          </div>
        )}
      </header>

      {error && <div className="cd-alert cd-alert-error">{error}</div>}

      {companies.length > 1 && (
        <div className="cs-filter cs-filterbox">
          <span className="cs-filter-label">{tr('Azienda')}</span>
          <button className={`cs-chip${!companyFilter ? ' active' : ''}`} onClick={() => setCompanyFilter('')}>{tr('Tutte le aziende')}</button>
          {companies.map(c => (
            <button key={c.id} className={`cs-chip${companyFilter === c.id ? ' active' : ''}`} onClick={() => setCompanyFilter(c.id)}>{c.name}</button>
          ))}
        </div>
      )}

      {section === 'esclusive' ? <div className="cs-plain">{renderList()}</div> : <section className="pd-panel cs-panel">{renderList()}</section>}
    </div>
  );
};
