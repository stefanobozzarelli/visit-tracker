import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { apiService } from '../services/api';
import { itNumberFormat, fmtNum } from '../utils/numberFormat';
import { tr } from '../i18n';

const ABK_GROUP_NAMES = ['materia', 'abk stone', 'abk group', 'gardenia ariana', 'versace', 'abk', 'flaviker'];

const formatCurrency = (amount: number) =>
  itNumberFormat({ style: 'currency', currency: 'EUR' }).format(Number(amount) || 0);

const STATUSES = [
  { value: 'aggiunta', label: 'Aggiunta' },
  { value: 'controllata', label: 'Controllata' },
  { value: 'fatturata', label: 'Fatturata' },
  { value: 'pagata', label: 'Pagata' },
  { value: 'pagati_subagenti', label: 'Pagati Subagenti' },
];

function statusLabel(s: string): string {
  const label = STATUSES.find(st => st.value === s)?.label;
  return label ? tr(label) : s;
}

export const CommissionDashboard: React.FC = () => {
  const [stats, setStats] = useState<any>(null);
  const [companies, setCompanies] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterCompany, setFilterCompany] = useState('');
  const [filterCountry, setFilterCountry] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');
  const companiesRef = useRef<any[]>([]);

  const countries = useMemo(() =>
    [...new Set(clients.map((c: any) => c.country).filter(Boolean))].sort(),
    [clients]);

  const [companiesReady, setCompaniesReady] = useState(false);

  // Load companies and clients once
  useEffect(() => {
    (async () => {
      try {
        const [compRes, cliRes] = await Promise.all([
          apiService.getCompanies(),
          apiService.getClients(),
        ]);
        const comps = compRes.data || [];
        setCompanies(comps);
        companiesRef.current = comps;
        setClients(cliRes.data || []);
        setCompaniesReady(true);
      } catch (e) { console.error(e); }
    })();
  }, []);

  // Load stats when filters change (only after companies are loaded)
  const loadStats = useCallback(async () => {
    if (!companiesReady) return;
    setLoading(true);
    try {
      const params: any = {};
      if (filterCompany === 'gruppo_abk') {
        const normalizedAbkNames = ABK_GROUP_NAMES.map(n => n.toLowerCase().trim());
        const matched: any[] = [];
        const ids = companiesRef.current
          .filter(c => {
            const normalized = c.name.toLowerCase().trim().replace(/\s+/g, ' ');
            const isMatch = normalizedAbkNames.includes(normalized);
            if (isMatch) matched.push(c.name);
            return isMatch;
          })
          .map(c => c.id);
        console.log('Gruppo ABK filter - All companies:', companiesRef.current.map(c => c.name), '→ Matched:', matched, '→ IDs:', ids);
        if (ids.length) params.company_ids = ids.join(',');
        else { setLoading(false); setStats({ total_gross: 0, total_net: 0, total_sub_agents: 0, count: 0, by_status: [], by_company: [], by_country: [], sub_agent_totals: [] }); return; }
      } else if (filterCompany) {
        params.company_id = filterCompany;
      }
      if (filterCountry) params.country = filterCountry;
      if (filterStartDate) params.start_date = filterStartDate;
      if (filterEndDate) params.end_date = filterEndDate;
      if (filterStatus) params.status = filterStatus;

      const statsRes = await apiService.getCommissionStats(params);
      setStats(statsRes.data);
    } catch (err) {
      console.error('Errore caricamento statistiche provvigioni:', err);
    }
    setLoading(false);
  }, [companiesReady, filterCompany, filterCountry, filterStatus, filterStartDate, filterEndDate]);

  useEffect(() => { loadStats(); }, [loadStats]);

  if (loading && !stats) return <div className="admin-tab-content adm-own"><div className="adm-empty">{tr('Caricamento statistiche...')}</div></div>;
  if (!stats) return <div className="admin-tab-content adm-own"><div className="adm-empty">{tr('Nessun dato disponibile')}</div></div>;

  const byStatus = stats.by_status || [];
  const byCompany = stats.by_company || [];
  const byCountry = stats.by_country || [];
  const bySubAgent = stats.sub_agent_totals || [];

  const maxOf = (rows: any[], key: string) => Math.max(1, ...rows.map(r => Number(r[key]) || 0));
  const bar = (value: number, max: number) => (
    <span className="adm-bar"><i style={{ width: `${Math.max(2, Math.round(((Number(value) || 0) / max) * 100))}%` }} /></span>
  );
  const accent = (c: string) => ({ ['--pd-accent' as any]: c } as React.CSSProperties);

  return (
    <div className="admin-tab-content adm-own">
      {/* Filters */}
      <div className="adm-filterbar">
        <select value={filterCompany} onChange={e => setFilterCompany(e.target.value)}>
          <option value="">{tr('Tutte le Aziende')}</option>
          <option value="gruppo_abk" style={{ fontWeight: 700 }}>── {tr('Gruppo ABK')} ──</option>
          {companies.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterCountry} onChange={e => setFilterCountry(e.target.value)}>
          <option value="">{tr('Tutti i Paesi')}</option>
          {countries.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <input type="date" value={filterStartDate} onChange={e => setFilterStartDate(e.target.value)} />
        <input type="date" value={filterEndDate} onChange={e => setFilterEndDate(e.target.value)} />
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="">{tr('Tutti gli Stati')}</option>
          {STATUSES.map(s => <option key={s.value} value={s.value}>{tr(s.label)}</option>)}
        </select>
      </div>

      {/* KPI Cards */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={accent('var(--pantone-tibetan-red)')}>
          <span>{tr('PROVVIGIONI LORDE')}</span>
          <strong>{formatCurrency(stats.total_gross || 0)}</strong>
        </div>
        <div className="pd-kpi" style={accent('var(--pantone-palm)')}>
          <span>{tr('PROVVIGIONI NETTE')}</span>
          <strong>{formatCurrency(stats.total_net || 0)}</strong>
        </div>
        <div className="pd-kpi" style={accent('var(--pantone-sudan-brown)')}>
          <span>{tr('PROVVIGIONI SUBAGENTI')}</span>
          <strong>{formatCurrency(stats.total_sub_agents || 0)}</strong>
        </div>
        <div className="pd-kpi" style={accent('var(--pantone-aqua-splash)')}>
          <span>{tr('FATTURE')}</span>
          <strong>{stats.count || 0}</strong>
        </div>
      </div>

      {/* By Status */}
      {byStatus.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-tibetan-red)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Per Stato')}</h2></div>
          <div className="adm-tablewrap">
            <table className="adm-rows">
              <thead><tr><th>{tr('STATO')}</th><th className="num">{tr('FATTURE')}</th><th className="num">{tr('LORDO')}</th><th className="num">{tr('NETTO')}</th></tr></thead>
              <tbody>
                {byStatus.map((row: any) => (
                  <tr key={row.status}>
                    <td><span className={`comm-status comm-status-${row.status}`}>{statusLabel(row.status)}</span></td>
                    <td className="num">{fmtNum(row.count)}</td>
                    <td className="num admin-amount">{formatCurrency(row.total_gross)}</td>
                    <td className="num admin-amount">{formatCurrency(row.total_net)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* By Company */}
      {byCompany.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-spice-route)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Per Azienda')}</h2></div>
          <div className="adm-tablewrap">
            <table className="adm-rows">
              <thead><tr><th>{tr('AZIENDA')}</th><th className="num">{tr('FATTURE')}</th><th className="num">{tr('LORDO')}</th><th className="num">{tr('NETTO')}</th></tr></thead>
              <tbody>
                {byCompany.map((row: any) => (
                  <tr key={row.company_id}><td><strong>{row.company_name}</strong>{bar(row.total_gross, maxOf(byCompany, 'total_gross'))}</td><td className="num">{fmtNum(row.count)}</td><td className="num admin-amount">{formatCurrency(row.total_gross)}</td><td className="num admin-amount">{formatCurrency(row.total_net)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* By Country */}
      {byCountry.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-sudan-brown)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Per Nazione')}</h2></div>
          <div className="adm-tablewrap">
            <table className="adm-rows">
              <thead><tr><th>{tr('NAZIONE')}</th><th className="num">{tr('FATTURE')}</th><th className="num">{tr('LORDO')}</th><th className="num">{tr('NETTO')}</th></tr></thead>
              <tbody>
                {byCountry.map((row: any) => (
                  <tr key={row.country}><td><strong>{row.country}</strong>{bar(row.total_gross, maxOf(byCountry, 'total_gross'))}</td><td className="num">{fmtNum(row.count)}</td><td className="num admin-amount">{formatCurrency(row.total_gross)}</td><td className="num admin-amount">{formatCurrency(row.total_net)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* By Sub-Agent */}
      {bySubAgent.length > 0 && (
        <div className="pd-panel" style={accent('var(--pantone-aqua-splash)')}>
          <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{tr('Per Subagente')}</h2></div>
          <div className="adm-tablewrap">
            <table className="adm-rows">
              <thead><tr><th>{tr('SUBAGENTE')}</th><th className="num">{tr('FATTURE')}</th><th className="num">{tr('PROVVIGIONI')}</th></tr></thead>
              <tbody>
                {bySubAgent.map((row: any) => (
                  <tr key={row.sub_agent_id}><td><strong>{row.sub_agent_name}</strong>{bar(row.total, maxOf(bySubAgent, 'total'))}</td><td className="num">{fmtNum(row.count)}</td><td className="num admin-amount">{formatCurrency(row.total)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default CommissionDashboard;
