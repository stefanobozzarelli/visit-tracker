import React, { useState, useEffect } from 'react';
import { apiService } from '../services/api';
import '../styles/CommissionSummaryDashboard.css';
import '../styles/restyle/Amministrazione.css';
import { itNumberFormat } from '../utils/numberFormat';
import { tr } from '../i18n';

interface CommissionStats {
  total_gross: number;
  total_net: number;
  by_company: Array<{
    company_id: string;
    company_name: string;
    total_gross: number;
    total_net: number;
  }>;
  by_country: Array<{
    country: string;
    total_gross: number;
    total_net: number;
  }>;
}

interface InvoiceStats {
  grand_total: number;
  revenue_by_company: Array<{
    company_id: string;
    company_name: string;
    total: number;
  }>;
  revenue_by_country: Array<{
    country: string;
    total: number;
  }>;
}

interface ExpenseAllocationData {
  total_expenses: number;
  total_allocated_expense: number;
  by_company: Array<{
    company_id: string;
    company_name: string;
    total_commission: number;
    allocated_expense: number;
  }>;
  by_country: Array<{
    country: string;
    total_commission: number;
    allocated_expense: number;
  }>;
}

export const CommissionSummaryDashboard: React.FC = () => {
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [status, setStatus] = useState<string>('');

  const [commissionStats, setCommissionStats] = useState<CommissionStats | null>(null);
  const [invoiceStats, setInvoiceStats] = useState<InvoiceStats | null>(null);
  const [expenseAllocation, setExpenseAllocation] = useState<ExpenseAllocationData | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());

  const formatCurrency = (value: number) => {
    return itNumberFormat({
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  };

  const loadData = async () => {
    setLoading(true);
    setError('');

    try {
      const filters: any = {};
      if (startDate) filters.start_date = startDate;
      if (endDate) filters.end_date = endDate;
      if (status) filters.status = status;

      // Fetch commission stats
      const commStatsRes = await apiService.getCommissionStats(filters);
      setCommissionStats(commStatsRes?.data || null);

      // Fetch invoice stats
      const invStatsRes = await apiService.getInvoiceStats(filters);
      setInvoiceStats(invStatsRes?.data || null);

      // Fetch expense allocation
      const expenseRes = await apiService.getExpenseAllocation(filters);
      setExpenseAllocation(expenseRes?.data || null);

      setLastUpdated(new Date());
    } catch (err) {
      console.error('Error loading dashboard data:', err);
      setError(tr('Errore nel caricamento dei dati. Riprova più tardi.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [startDate, endDate, status]);

  const accent = (c: string) => ({ ['--pd-accent' as any]: c } as React.CSSProperties);
  const PALETTE = ['var(--pantone-tibetan-red)', 'var(--pantone-spice-route)', 'var(--pantone-sudan-brown)', 'var(--pantone-tigers-eye)', 'var(--pantone-palm)', 'var(--pantone-aqua-splash)'];

  const KPICard: React.FC<{ value: number; label: string; color: string }> = ({ value, label, color }) => (
    <div className="pd-kpi" style={accent(color)}>
      <span>{label}</span>
      <strong>{formatCurrency(value)}</strong>
    </div>
  );

  const MiniKPIs: React.FC<{ fatturato: number; gross: number; net: number }> = ({ fatturato, gross, net }) => (
    <div className="adm-mini-kpis">
      <div><span>{tr('Fatturato')}</span><strong>{formatCurrency(fatturato)}</strong></div>
      <div><span>{tr('Provvigioni Lorde')}</span><strong>{formatCurrency(gross)}</strong></div>
      <div><span>{tr('Provvigioni Nette')}</span><strong className={net < 0 ? 'neg' : ''}>{formatCurrency(net)}</strong></div>
    </div>
  );

  const totalFatturato = invoiceStats?.grand_total || 0;
  const totalProvvigioniLorde = commissionStats?.total_gross || 0;
  const totalExpenses = expenseAllocation?.total_allocated_expense || 0;
  const totalProvvigioniNette = totalProvvigioniLorde - totalExpenses;

  return (
    <div className="admin-tab-content adm-own">
      {/* Filters + timestamp */}
      <div className="adm-filterbar">
        <label className="adm-field">
          <span>{tr('Data Inizio:')}</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </label>
        <label className="adm-field">
          <span>{tr('Data Fine:')}</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </label>
        <label className="adm-field">
          <span>{tr('Stato:')}</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{tr('Tutti gli stati')}</option>
            <option value="aggiunta">{tr('Aggiunta')}</option>
            <option value="controllata">{tr('Controllata')}</option>
            <option value="fatturata">{tr('Fatturata')}</option>
            <option value="pagata">{tr('Pagata')}</option>
            <option value="pagati_subagenti">{tr('Pagati Subagenti')}</option>
          </select>
        </label>
        <div className="adm-stamp">
          {tr('Generato il:')} <strong>{lastUpdated.toLocaleString('it-IT')}</strong>
        </div>
      </div>

      {error && <div className="adm-error">{error}</div>}
      {loading && <div className="adm-empty">{tr('Caricamento dati...')}</div>}

      {!loading && commissionStats && invoiceStats && (
        <>
          {/* Totals Row */}
          <h2 className="adm-section-title">{tr('Riepilogo Totale')}</h2>
          <div className="pd-kpis adm-kpis-3">
            <KPICard value={totalFatturato} label={tr('Fatturato Totale')} color="var(--pantone-tibetan-red)" />
            <KPICard value={totalProvvigioniLorde} label={tr('Provvigioni Lorde')} color="var(--pantone-palm)" />
            <KPICard value={totalProvvigioniNette} label={tr('Provvigioni Nette')} color="var(--pantone-sudan-brown)" />
          </div>

          {/* By Company */}
          {commissionStats.by_company && commissionStats.by_company.length > 0 && (
            <>
              <h2 className="adm-section-title">{tr('Per Azienda')}</h2>
              <div className="adm-sum-grid">
                {commissionStats.by_company.map((company, i) => {
                  const companyFatturato =
                    invoiceStats.revenue_by_company?.find(
                      (c) => c.company_id === company.company_id
                    )?.total || 0;
                  const companyExpense =
                    expenseAllocation?.by_company?.find(
                      (c) => c.company_id === company.company_id
                    )?.allocated_expense || 0;
                  const companyNetCommission = company.total_gross - companyExpense;

                  return (
                    <div key={company.company_id} className="pd-panel" style={accent(PALETTE[i % PALETTE.length])}>
                      <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{company.company_name}</h2></div>
                      <MiniKPIs fatturato={companyFatturato} gross={company.total_gross} net={companyNetCommission} />
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* By Country */}
          {commissionStats.by_country && commissionStats.by_country.length > 0 && (
            <>
              <h2 className="adm-section-title">{tr('Per Nazione')}</h2>
              <div className="adm-sum-grid">
                {commissionStats.by_country.map((country, i) => {
                  const countryFatturato =
                    invoiceStats.revenue_by_country?.find(
                      (c) => c.country === country.country
                    )?.total || 0;
                  const countryExpense =
                    expenseAllocation?.by_country?.find(
                      (c) => c.country === country.country
                    )?.allocated_expense || 0;
                  const countryNetCommission = country.total_gross - countryExpense;

                  return (
                    <div key={country.country} className="pd-panel" style={accent(PALETTE[(i + 3) % PALETTE.length])}>
                      <div className="pd-panel-head"><h2 className="adm-head-title"><i className="adm-dot" />{country.country}</h2></div>
                      <MiniKPIs fatturato={countryFatturato} gross={country.total_gross} net={countryNetCommission} />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

export default CommissionSummaryDashboard;
