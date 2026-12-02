import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import '../styles/ProjectDetail.css';
import '../styles/Statistics.css';
import { apiService } from '../services/api';
import { fmtNum } from '../utils/numberFormat';
import { useT, tr } from '../i18n';

export const Statistics: React.FC = () => {
  const { t } = useT();
  const { user } = useAuth();
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Default date range: last 30 days
  const today = new Date().toISOString().split('T')[0];
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const [startDate, setStartDate] = useState(thirtyDaysAgo);
  const [endDate, setEndDate] = useState(today);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiService.getStatistics({ startDate, endDate });
      if (res.success) setData(res.data || []);
      else setError(res.error || tr('Errore nel caricamento delle statistiche'));
    } catch (e: any) {
      const msg = e?.response?.data?.error || e?.message || tr('Errore nel caricamento delle statistiche');
      setError(msg);
    }
    setLoading(false);
  };

  useEffect(() => { loadData(); }, []);

  // Format currency
  const fmtCurrency = (val: number) => val ? `\u20AC ${fmtNum(val, { minimumFractionDigits: 0 })}` : '-';

  // Format date
  const fmtDate = (val: string) => {
    if (!val) return '-';
    try { return new Date(val).toLocaleDateString('it-IT'); } catch { return '-'; }
  };

  // Completion rate color
  const rateColor = (rate: number) => {
    if (rate >= 70) return '#5F6230';
    if (rate >= 40) return '#A46F37';
    return '#6F303A';
  };

  // Totals for the KPI tiles (display only)
  const sum = (k: string) => data.reduce((acc, u: any) => acc + (Number(u[k]) || 0), 0);
  const totalAssigned = sum('tasks_assigned');
  const totalCompleted = sum('tasks_completed');
  const overallRate = totalAssigned > 0 ? Math.round((totalCompleted / totalAssigned) * 100) : null;

  return (
    <div className="pd-page stats-page">
      <header className="pd-hero stats-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{t('page.statistics')}</span>
            <span className="pd-chip pd-chip-soft">{fmtDate(startDate)} → {fmtDate(endDate)}</span>
          </div>
          <h1 className="pd-title">{t('page.statistics')}</h1>
          <p className="pd-subtitle">{tr('Statistiche di attività per utente')} · {tr('{n} utenti', { n: data.length })}</p>
        </div>
      </header>

      <div className="stats-filters">
        <div className="stats-filter-group">
          <label>{tr('Data inizio')}</label>
          <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} />
        </div>
        <div className="stats-filter-group">
          <label>{tr('Data fine')}</label>
          <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} />
        </div>
        <button className="pd-btn pd-btn-primary stats-apply-btn" onClick={loadData}>{tr('Applica filtri')}</button>
      </div>

      {error && <div className="stats-error">{error}</div>}

      {!loading && (
        <div className="pd-kpis">
          <div className="pd-kpi" style={{ '--pd-accent': '#6F303A' } as React.CSSProperties}>
            <span>{tr('Incontri clienti')}</span>
            <strong>{fmtNum(sum('visits_count'))}</strong>
            <small>{tr('Report')}: {fmtNum(sum('reports_count'))}</small>
          </div>
          <div className="pd-kpi" style={{ '--pd-accent': '#B0AF6A' } as React.CSSProperties}>
            <span>{tr('Completamento %')}</span>
            <strong>{overallRate != null ? `${overallRate}%` : '-'}</strong>
            <small>{tr('Attività assegnate')}: {fmtNum(totalAssigned)}</small>
          </div>
          <div className="pd-kpi" style={{ '--pd-accent': '#A46F37' } as React.CSSProperties}>
            <span>{tr('Valore offerte')}</span>
            <strong>{fmtCurrency(sum('offers_total_value'))}</strong>
            <small>{tr('Offerte')}: {fmtNum(sum('offers_count'))}</small>
          </div>
          <div className="pd-kpi" style={{ '--pd-accent': '#94CCCF' } as React.CSSProperties}>
            <span>{tr('Valore ordini')}</span>
            <strong>{fmtCurrency(sum('orders_total_value'))}</strong>
            <small>{tr('Ordini')}: {fmtNum(sum('orders_count'))}</small>
          </div>
        </div>
      )}

      <section className="pd-panel stats-panel" style={{ '--pd-accent': '#AF6047' } as React.CSSProperties}>
        <div className="pd-panel-head">
          <h2>{tr('Dettaglio per utente')}<span className="pd-panel-extra">{tr('{n} utenti', { n: data.length })}</span></h2>
        </div>

      {loading ? (
        <p className="stats-loading">{tr('Caricamento...')}</p>
      ) : (
        <div className="stats-table-wrap">
          <table className="stats-table">
            <thead>
              <tr>
                <th className="stats-col-name">{tr('Utente')}</th>
                <th className="stats-col-num">{tr('Incontri clienti')}</th>
                <th className="stats-col-num">{tr('Report')}</th>
                <th className="stats-col-num">{tr('Attività create')}</th>
                <th className="stats-col-num">{tr('Attività assegnate')}</th>
                <th className="stats-col-num">{tr('Completamento %')}</th>
                <th className="stats-col-num">{tr('Offerte')}</th>
                <th className="stats-col-num">{tr('Valore offerte')}</th>
                <th className="stats-col-num">{tr('Ordini')}</th>
                <th className="stats-col-num">{tr('Valore ordini')}</th>
                <th className="stats-col-num">{tr('Reclami')}</th>
                <th className="stats-col-num">{tr('Visite aziende')}</th>
                <th className="stats-col-num">{tr('Showroom')}</th>
                <th className="stats-col-num">{tr('File')}</th>
                <th className="stats-col-num">{tr('Accessi')}</th>
                <th>{tr('Ultimo accesso')}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((u: any) => {
                const completionRate = u.tasks_assigned > 0
                  ? Math.round((u.tasks_completed / u.tasks_assigned) * 100)
                  : 0;
                return (
                  <tr key={u.id}>
                    <td className="stats-col-name">
                      <span className="stats-user-name">{u.name}</span>
                      <span className="stats-role-badge">{u.role}</span>
                    </td>
                    <td className="stats-col-num">{u.visits_count || 0}</td>
                    <td className="stats-col-num">{u.reports_count || 0}</td>
                    <td className="stats-col-num">{u.tasks_created || 0}</td>
                    <td className="stats-col-num">{u.tasks_assigned || 0}</td>
                    <td className="stats-col-num">
                      {u.tasks_assigned > 0 ? (
                        <span className="stats-rate">
                          <span className="stats-rate-bar"><i style={{ width: `${Math.min(100, completionRate)}%`, background: rateColor(completionRate) }} /></span>
                          <span style={{ color: rateColor(completionRate), fontWeight: 600 }}>{completionRate}%</span>
                        </span>
                      ) : '-'}
                    </td>
                    <td className="stats-col-num">{u.offers_count || 0}</td>
                    <td className="stats-col-num">{fmtCurrency(u.offers_total_value)}</td>
                    <td className="stats-col-num">{u.orders_count || 0}</td>
                    <td className="stats-col-num">{fmtCurrency(u.orders_total_value)}</td>
                    <td className="stats-col-num">{u.claims_count || 0}</td>
                    <td className="stats-col-num">{u.company_visits_count || 0}</td>
                    <td className="stats-col-num">{u.showrooms_count || 0}</td>
                    <td className="stats-col-num">{u.files_uploaded || 0}</td>
                    <td className="stats-col-num">{u.login_count || 0}</td>
                    <td className="stats-col-date">{fmtDate(u.last_login)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </section>
    </div>
  );
};

export default Statistics;
