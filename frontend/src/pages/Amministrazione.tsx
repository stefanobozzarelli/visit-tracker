import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { InvoicesTab, StatisticsTab, AssistantTab } from './Revenue';
import { CommissionDashboard } from './CommissionDashboard';
import { CommissionRates } from './CommissionRates';
import { CommissionSchedules } from './CommissionSchedules';
import { SubAgents } from './SubAgents';
import { CommissionInvoices } from './CommissionInvoices';
import { CommissionSummaryDashboard } from './CommissionSummaryDashboard';
import { PriceListsTab } from './PriceLists';
import { ArticlesTab } from './Articles';
import '../styles/Revenue.css';
import '../styles/Amministrazione.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/Amministrazione.css';
import { useT, tr } from '../i18n';

type TopTab = 'fatturato' | 'provvigioni';
type RevenueSubTab = 'invoices' | 'statistics' | 'articles' | 'pricelists' | 'assistant';
type CommissionSubTab = 'dashboard' | 'aziende' | 'scale' | 'subagenti' | 'fatture' | 'summary';

const canAccess = (user: any) =>
  user?.role === 'master_admin' || user?.role === 'manager' || (user?.role === 'admin' && user?.can_view_revenue);

export const Amministrazione: React.FC = () => {
  const { t } = useT();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Derive top tab from URL path
  const pathSegment = location.pathname.split('/')[2] || 'fatturato';
  const initialTopTab: TopTab = pathSegment === 'provvigioni' ? 'provvigioni' : 'fatturato';

  const [topTab, setTopTab] = useState<TopTab>(initialTopTab);
  const [revenueSubTab, setRevenueSubTab] = useState<RevenueSubTab>('invoices');
  const [commissionSubTab, setCommissionSubTab] = useState<CommissionSubTab>('dashboard');

  useEffect(() => {
    if (user && !canAccess(user)) navigate('/dashboard');
  }, [user, navigate]);

  useEffect(() => {
    const seg = location.pathname.split('/')[2] || 'fatturato';
    if (seg === 'provvigioni' && topTab !== 'provvigioni') setTopTab('provvigioni');
    else if (seg !== 'provvigioni' && topTab !== 'fatturato') setTopTab('fatturato');
  }, [location.pathname]);

  const handleTopTabChange = (tab: TopTab) => {
    setTopTab(tab);
    navigate(`/amministrazione/${tab}`);
  };

  if (!user || !canAccess(user)) return null;

  return (
    <div className="pd-page adm-rs">
      <div className="pd-hero adm-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{topTab === 'fatturato' ? tr('Fatturato') : tr('Provvigioni')}</span>
          </div>
          <h1 className="pd-title">{t('menu.admin.amministrazione')}</h1>
          <p className="pd-subtitle">{tr('Gestisci fatturato, provvigioni e subagenti')}</p>
        </div>
      </div>

      {/* Top-level tabs */}
      <div className="adm-tabs">
        <button
          className={`adm-tab ${topTab === 'fatturato' ? 'active' : ''}`}
          onClick={() => handleTopTabChange('fatturato')}
        >
          {tr('Fatturato')}
        </button>
        <button
          className={`adm-tab ${topTab === 'provvigioni' ? 'active' : ''}`}
          onClick={() => handleTopTabChange('provvigioni')}
        >
          {tr('Provvigioni')}
        </button>
      </div>

      {/* Fatturato section */}
      {topTab === 'fatturato' && (
        <>
          <div className="adm-tabs adm-tabs-sub">
            {([
              { key: 'invoices' as RevenueSubTab, label: 'Fatture' },
              { key: 'statistics' as RevenueSubTab, label: 'Statistiche' },
              { key: 'articles' as RevenueSubTab, label: 'Articoli' },
              { key: 'pricelists' as RevenueSubTab, label: 'Listini' },
              { key: 'assistant' as RevenueSubTab, label: 'Assistente AI' },
            ]).map(tab => (
              <button
                key={tab.key}
                className={`adm-tab ${revenueSubTab === tab.key ? 'active' : ''}`}
                onClick={() => setRevenueSubTab(tab.key)}
              >
                {tr(tab.label)}
              </button>
            ))}
          </div>
          {revenueSubTab === 'invoices' && <InvoicesTab />}
          {revenueSubTab === 'statistics' && <StatisticsTab />}
          {revenueSubTab === 'articles' && <ArticlesTab />}
          {revenueSubTab === 'pricelists' && <PriceListsTab />}
          {revenueSubTab === 'assistant' && <AssistantTab />}
        </>
      )}

      {/* Provvigioni section */}
      {topTab === 'provvigioni' && (
        <>
          <div className="adm-tabs adm-tabs-sub">
            {([
              { key: 'dashboard' as CommissionSubTab, label: 'Dashboard' },
              { key: 'summary' as CommissionSubTab, label: 'Dashboard Riepilogativa' },
              { key: 'aziende' as CommissionSubTab, label: 'Aziende' },
              { key: 'scale' as CommissionSubTab, label: 'Scale provvigionali' },
              { key: 'subagenti' as CommissionSubTab, label: 'Subagenti' },
              { key: 'fatture' as CommissionSubTab, label: 'Fatture' },
            ]).map(tab => (
              <button
                key={tab.key}
                className={`adm-tab ${commissionSubTab === tab.key ? 'active' : ''}`}
                onClick={() => setCommissionSubTab(tab.key)}
              >
                {tr(tab.label)}
              </button>
            ))}
          </div>
          {commissionSubTab === 'dashboard' && <CommissionDashboard />}
          {commissionSubTab === 'summary' && <CommissionSummaryDashboard />}
          {commissionSubTab === 'aziende' && <CommissionRates />}
          {commissionSubTab === 'scale' && <CommissionSchedules />}
          {commissionSubTab === 'subagenti' && <SubAgents />}
          {commissionSubTab === 'fatture' && <CommissionInvoices />}
        </>
      )}
    </div>
  );
};

export default Amministrazione;
