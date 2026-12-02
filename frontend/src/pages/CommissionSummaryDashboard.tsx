import React, { useState, useEffect } from 'react';
import { apiService } from '../services/api';
import '../styles/CommissionSummaryDashboard.css';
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

  const KPICard: React.FC<{ value: number; label: string }> = ({ value, label }) => (
    <div className="summary-kpi-card">
      <div className="summary-kpi-value">{formatCurrency(value)}</div>
      <div className="summary-kpi-label">{label}</div>
    </div>
  );

  const totalFatturato = invoiceStats?.grand_total || 0;
  const totalProvvigioniLorde = commissionStats?.total_gross || 0;
  const totalExpenses = expenseAllocation?.total_allocated_expense || 0;
  const totalProvvigioniNette = totalProvvigioniLorde - totalExpenses;

  return (
    <div className="summary-container">
      {/* Header with timestamp */}
      <div className="summary-header">
        <div className="summary-timestamp">
          {tr('Generato il:')} <strong>{lastUpdated.toLocaleString('it-IT')}</strong>
        </div>
      </div>

      {/* Filters */}
      <div className="summary-filters">
        <div className="filter-group">
          <label>{tr('Data Inizio:')}</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div className="filter-group">
          <label>{tr('Data Fine:')}</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
        <div className="filter-group">
          <label>{tr('Stato:')}</label>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">{tr('Tutti gli stati')}</option>
            <option value="aggiunta">{tr('Aggiunta')}</option>
            <option value="controllata">{tr('Controllata')}</option>
            <option value="fatturata">{tr('Fatturata')}</option>
            <option value="pagata">{tr('Pagata')}</option>
            <option value="pagati_subagenti">{tr('Pagati Subagenti')}</option>
          </select>
        </div>
      </div>

      {error && <div className="error-message">{error}</div>}
      {loading && <div className="loading-message">{tr('Caricamento dati...')}</div>}

      {!loading && commissionStats && invoiceStats && (
        <>
          {/* Totals Row */}
          <h2 className="summary-section-title">{tr('Riepilogo Totale')}</h2>
          <div className="summary-kpi-row">
            <KPICard value={totalFatturato} label={tr('Fatturato Totale')} />
            <KPICard value={totalProvvigioniLorde} label={tr('Provvigioni Lorde')} />
            <KPICard value={totalProvvigioniNette} label={tr('Provvigioni Nette')} />
          </div>

          {/* By Company */}
          {commissionStats.by_company && commissionStats.by_company.length > 0 && (
            <>
              <h2 className="summary-section-title">{tr('Per Azienda')}</h2>
              {commissionStats.by_company.map((company) => {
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
                  <div key={company.company_id}>
                    <h3 className="summary-section-subtitle">{company.company_name}</h3>
                    <div className="summary-kpi-row">
                      <KPICard value={companyFatturato} label={tr('Fatturato')} />
                      <KPICard value={company.total_gross} label={tr('Provvigioni Lorde')} />
                      <KPICard value={companyNetCommission} label={tr('Provvigioni Nette')} />
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {/* By Country */}
          {commissionStats.by_country && commissionStats.by_country.length > 0 && (
            <>
              <h2 className="summary-section-title">{tr('Per Nazione')}</h2>
              {commissionStats.by_country.map((country) => {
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
                  <div key={country.country}>
                    <h3 className="summary-section-subtitle">{country.country}</h3>
                    <div className="summary-kpi-row">
                      <KPICard value={countryFatturato} label={tr('Fatturato')} />
                      <KPICard value={country.total_gross} label={tr('Provvigioni Lorde')} />
                      <KPICard value={countryNetCommission} label={tr('Provvigioni Nette')} />
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
    </div>
  );
};

export default CommissionSummaryDashboard;
