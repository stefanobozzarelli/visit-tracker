import React from 'react';
import { Outlet, Navigate, useLocation, Link } from 'react-router-dom';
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
  const { t } = useT();
  const offline = useServerOffline();
  return (
    <header className="attivita-bar">
      <Link to="/" className="attivita-bar-title">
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
          onClick={() => { leaveAttivitaApp(); window.location.assign('/dashboard'); }}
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
    // The router works under /attivita here: the list is "/" (= /attivita, the address the installed
    // webapp opens at, also offline). Dashboard (after the login), /tasks and /attivita go to the list
    if (['/dashboard', '/tasks', '/attivita'].includes(location.pathname)) {
      return <Navigate to={{ pathname: '/', search: location.search }} replace />;
    }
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
