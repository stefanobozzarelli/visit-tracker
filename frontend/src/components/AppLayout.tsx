import React from 'react';
import { Outlet, Navigate, useLocation, useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Sidebar } from './Sidebar';
import { OfflineIndicator } from './OfflineIndicator';
import { isAttivitaApp, leaveAttivitaApp } from '../utils/appMode';
import { useT, tr } from '../i18n';
import { forceAppUpdate } from '../services/appUpdate';
import { useServerOffline } from '../hooks/useServerOffline';
import '../styles/AppLayout.css';

/** Top bar of the Attività app (Attività installed as a separate webapp): no sidebar. */
const AttivitaBar: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useT();
  const offline = useServerOffline();
  return (
    <header className="attivita-bar">
      <Link to="/attivita" className="attivita-bar-title">
        <img src="/icon-attivita-192.png" alt="" />
        <span>{t('page.tasks')}</span>
      </Link>
      <div className="attivita-bar-actions">
        {/* Same as "Aggiorna app" in the TradeFlow sidebar: latest version of the app (data are kept) */}
        <button
          type="button"
          className="pd-btn pd-btn-sm attivita-bar-btn"
          disabled={offline}
          title={offline ? tr('Disponibile solo online') : t('menu.update')}
          onClick={() => forceAppUpdate()}
        >
          ⟳ {t('menu.update')}
        </button>
        <button
          type="button"
          className="pd-btn pd-btn-sm attivita-bar-btn"
          onClick={() => { leaveAttivitaApp(); navigate('/dashboard'); }}
        >
          {tr('Apri Tradeflow')}
        </button>
      </div>
    </header>
  );
};

export const AppLayout: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  // Accounts made from the Ferie module only see that section (and their profile)
  if (user?.leave_only && !location.pathname.startsWith('/ferie') && !location.pathname.startsWith('/profile')) {
    return <Navigate to="/ferie" replace />;
  }
  if (isAttivitaApp()) {
    // After the login the app lands on the dashboard: in the Attività app go to Attività
    if (location.pathname === '/dashboard') return <Navigate to="/attivita" replace />;
    // The list always at /attivita: the address the installed webapp opens at, also offline
    if (location.pathname === '/tasks') return <Navigate to={{ pathname: '/attivita', search: location.search }} replace />;
    return (
      <div className="app-layout app-layout--attivita">
        <div className="app-layout-main">
          <AttivitaBar />
          <OfflineIndicator hideOffline />
          <div className="app-layout-content">
            <Outlet />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="app-layout">
      <Sidebar />
      <div className="app-layout-main">
        <OfflineIndicator hideOffline={/^\/(tasks|todos|attivita)(\/|$)/.test(location.pathname)} />
        <div className="app-layout-content">
          <Outlet />
        </div>
      </div>
    </div>
  );
};

export default AppLayout;
