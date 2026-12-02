import React, { useState, useEffect } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { forceAppUpdate } from '../services/appUpdate';
import '../styles/Sidebar.css';
import { quoteOfTheDay } from '../utils/dailyQuote';
import { useT } from '../i18n';

const DEFAULT_MENU_ORDER = [
  'dashboard',
  'contacts',
  'customer-prices',
  'showrooms',
  'visits',
  'orders',
  'companies',
  'company-visits',
  'tasks',
  'projects',
  'offers',
  'claims',
  'opportunities',
  'trips',
  'reports',
];

type MenuItemKey = typeof DEFAULT_MENU_ORDER[number];

const MENU_ITEMS: Record<MenuItemKey, { path: string; label: string; icon: string }> = {
  dashboard: { path: '/dashboard', label: 'Dashboard', icon: '◊' },
  visits: { path: '/visits', label: 'Incontri clienti', icon: '📅' },
  orders: { path: '/orders', label: 'Ordini', icon: '📦' },
  'company-visits': { path: '/company-visits', label: 'Incontri fornitori', icon: '🏢' },
  companies: { path: '/companies', label: 'Fornitori', icon: '🏠' },
  contacts: { path: '/contacts', label: 'Clienti', icon: '👥' },
  'customer-prices': { path: '/prezzi-clienti', label: 'Prezzi clienti', icon: '€' },
  showrooms: { path: '/showrooms', label: 'Showrooms', icon: '🏬' },
  projects: { path: '/projects', label: 'Progetti', icon: '📁' },
  offers: { path: '/offers', label: 'Offerte', icon: '📋' },
  tasks: { path: '/tasks', label: 'Attività', icon: '✓' },
  claims: { path: '/claims', label: 'Reclami', icon: '⚠' },
  opportunities: { path: '/opportunities', label: 'Opportunità', icon: '🎯' },
  reports: { path: '/reports', label: 'Report', icon: '📄' },
  trips: { path: '/trips', label: 'Viaggi', icon: '✈' },
};

export const Sidebar: React.FC = () => {
  const { user, logout } = useAuth();
  const { t } = useT();
  const [open, setOpen] = useState(false);
  // Phrase of the day: re-checked every minute, so it changes at midnight with the app open
  const [quote, setQuote] = useState(() => quoteOfTheDay());
  useEffect(() => {
    const t = setInterval(() => setQuote(q => { const n = quoteOfTheDay(); return n.text === q.text ? q : n; }), 60000);
    return () => clearInterval(t);
  }, []);
  const [collapsed, setCollapsed] = useState(() => {
    return localStorage.getItem('sidebar-collapsed') === 'true';
  });
  const [menuOrder, setMenuOrder] = useState<MenuItemKey[]>(DEFAULT_MENU_ORDER);
  const [draggedItem, setDraggedItem] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem('sidebar-collapsed', String(collapsed));
    document.documentElement.style.setProperty(
      '--sidebar-width',
      collapsed ? '64px' : '260px'
    );
  }, [collapsed]);

  // Load sidebar menu order on mount
  useEffect(() => {
    const loadMenuOrder = async () => {
      try {
        const result = await apiService.getSidebarMenuOrder();
        if (result.success && result.data && Array.isArray(result.data)) {
          let order = result.data as MenuItemKey[];
          // Ensure 'reports' is present (it lives after 'trips' as its own section)
          if (!order.includes('reports')) {
            const tripsIdx = order.indexOf('trips');
            if (tripsIdx >= 0) {
              order = [...order.slice(0, tripsIdx + 1), 'reports', ...order.slice(tripsIdx + 1)];
            } else {
              order = [...order, 'reports'];
            }
          }
          // New sections added after the order was saved: put them where they sit by default
          if (!order.some(k => k !== 'reports')) order = [...DEFAULT_MENU_ORDER];
          for (const key of DEFAULT_MENU_ORDER) {
            if (order.includes(key)) continue;
            const before = DEFAULT_MENU_ORDER[DEFAULT_MENU_ORDER.indexOf(key) - 1];
            const at = before ? order.indexOf(before) : -1;
            order = at >= 0 ? [...order.slice(0, at + 1), key, ...order.slice(at + 1)] : [...order, key];
          }
          setMenuOrder(order);
        }
      } catch {
        // Use default order on error
        setMenuOrder(DEFAULT_MENU_ORDER);
      }
    };
    loadMenuOrder();
  }, []);

  const handleDragStart = (e: React.DragEvent, itemKey: string) => {
    setDraggedItem(itemKey);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = async (e: React.DragEvent, dropItemKey: string) => {
    e.preventDefault();
    if (!draggedItem || draggedItem === dropItemKey) {
      setDraggedItem(null);
      return;
    }

    const draggedIndex = menuOrder.indexOf(draggedItem as MenuItemKey);
    const dropIndex = menuOrder.indexOf(dropItemKey as MenuItemKey);

    if (draggedIndex === -1 || dropIndex === -1) {
      setDraggedItem(null);
      return;
    }

    const newOrder = [...menuOrder];
    const [item] = newOrder.splice(draggedIndex, 1);
    newOrder.splice(dropIndex, 0, item);
    setMenuOrder(newOrder);
    setDraggedItem(null);

    // Save to backend
    try {
      await apiService.saveSidebarMenuOrder(newOrder);
    } catch (error) {
      console.error('Failed to save menu order:', error);
    }
  };

  if (!user) return null;

  const isMasterAdmin = user.role === 'master_admin';
  const isAdmin = user.role === 'admin' || isMasterAdmin;
  const isManager = user.role === 'manager' || isMasterAdmin;
  const canViewRevenue = isMasterAdmin || (user.role === 'admin' && !!user.can_view_revenue);

  const leaveOnly = !!user.leave_only;
  const showLeave = !!(user.leave_enabled || user.leave_admin || isMasterAdmin);

  const closeSidebar = () => setOpen(false);
  const toggleCollapse = () => setCollapsed(!collapsed);

  const initials = user.name
    ? user.name.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
    : '?';

  return (
    <>
      {/* Mobile hamburger */}
      <button className="sidebar-toggle" onClick={() => setOpen(!open)} aria-label={t('menu.open')}>
        {open ? '✕' : '☰'}
      </button>

      {/* Overlay for mobile */}
      <div
        className={`sidebar-overlay ${open ? 'visible' : ''}`}
        onClick={closeSidebar}
      />

      <aside className={`sidebar ${open ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`}>
        {/* Logo */}
        <div className="sidebar-header">
          <Link to={leaveOnly ? '/ferie' : '/dashboard'} className="sidebar-logo" onClick={closeSidebar}>
            <div className="sidebar-logo-icon">TF</div>
            {!collapsed && (
              <span className="sidebar-brand">
                <span className="sidebar-logo-text">TradeFlow</span>
                <span className="sidebar-pantone" title="Pantone 14-4812 TCX · Aqua Splash, colore 2027">
                  <span className="sidebar-pantone-name">Aqua Splash 2027</span>
                  <span className="sidebar-pantone-sub">Pantone® Color</span>
                </span>
              </span>
            )}
          </Link>
          <button className="sidebar-collapse-btn" onClick={toggleCollapse} title={collapsed ? t('menu.expand') : t('menu.collapse')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {collapsed
                ? <><polyline points="9 18 15 12 9 6" /></>
                : <><polyline points="15 18 9 12 15 6" /></>
              }
            </svg>
          </button>
        </div>

        {/* Quote of the day */}
        {!collapsed && (
          <div className="sidebar-quote" title={t('menu.quote')}>
            <div className="sidebar-quote-text">“{quote.text}”</div>
            <div className="sidebar-quote-author">{quote.author}</div>
          </div>
        )}

        {/* Navigation */}
        <nav className="sidebar-nav">
          {showLeave && (
            <div className="sidebar-section">
              <div className="sidebar-section-label">{t('menu.section.office')}</div>
              <NavLink
                to="/ferie"
                className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                onClick={closeSidebar}
              >
                <span className="sidebar-link-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg></span>
                {t('menu.ferie')}
              </NavLink>
            </div>
          )}
          {!leaveOnly && (
          <div className="sidebar-section">
            <div className="sidebar-section-label">{t('menu.section.main')}</div>
            {menuOrder.map((itemKey) => {
              const item = MENU_ITEMS[itemKey];
              if (!item) return null;
              return (
                <React.Fragment key={itemKey}>
                  <div
                    draggable
                    onDragStart={(e) => handleDragStart(e, itemKey)}
                    onDragOver={handleDragOver}
                    onDrop={(e) => handleDrop(e, itemKey)}
                    className={`sidebar-link-wrapper ${draggedItem === itemKey ? 'dragging' : ''}`}
                  >
                    <NavLink
                      to={item.path}
                      className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                      onClick={closeSidebar}
                    >
                      <span className="sidebar-link-drag-handle">⋮⋮</span>
                      <span className="sidebar-link-icon">
                        {itemKey === 'dashboard' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>}
                        {itemKey === 'visits' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>}
                        {itemKey === 'company-visits' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 9h1"/><path d="M9 13h1"/><path d="M9 17h1"/></svg>}
                        {itemKey === 'companies' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>}
                        {itemKey === 'contacts' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>}
                        {itemKey === 'projects' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>}
                        {itemKey === 'tasks' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>}
                        {itemKey === 'orders' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16.5 9.4l-9-5.19"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>}
                        {itemKey === 'offers' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>}
                        {itemKey === 'showrooms' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 3h18v4H3z"/><path d="M3 7v14h18V7"/><path d="M9 21V11h6v10"/></svg>}
                        {itemKey === 'claims' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>}
                        {itemKey === 'opportunities' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>}
                        {itemKey === 'trips' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.69 12 19.79 19.79 0 0 1 1.61 3.38 2 2 0 0 1 3.6 1.18h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.69a16 16 0 0 0 6.4 6.4l1.56-1.56a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>}
                        {itemKey === 'customer-prices' && <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>}
                        {itemKey === 'reports' &&<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>}
                      </span>
                      {t('menu.' + itemKey)}
                    </NavLink>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          )}

          {!leaveOnly && (isAdmin || isManager) && (
            <>
              <div className="sidebar-divider" />
              <div className="sidebar-section">
                <div className="sidebar-section-label">{t('menu.section.admin')}</div>
                {canViewRevenue && (
                <NavLink
                  to="/amministrazione"
                  className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                  onClick={closeSidebar}
                >
                  <span className="sidebar-link-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg></span>
                  {t('menu.admin.amministrazione')}
                </NavLink>
                )}
                <NavLink
                  to="/statistics"
                  className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                  onClick={closeSidebar}
                >
                  <span className="sidebar-link-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg></span>
                  {t('menu.admin.statistics')}
                </NavLink>
                <NavLink
                  to="/settings"
                  className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                  onClick={closeSidebar}
                >
                  <span className="sidebar-link-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></span>
                  {t('menu.admin.settings')}
                </NavLink>
              </div>
            </>
          )}
        </nav>

        {/* Aggiorna app (per l'app installata su iPhone, senza tasto ricarica) */}
        <div style={{ padding: collapsed ? '0.5rem' : '0.5rem 0.75rem' }}>
          <button
            type="button"
            className="sidebar-link sidebar-update-btn"
            onClick={() => { closeSidebar(); forceAppUpdate(); }}
            title={t('menu.update')}
          >
            <span className="sidebar-link-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg></span>
            {!collapsed && t('menu.update')}
          </button>
        </div>

        {/* Footer with user info */}
        <div className="sidebar-footer">
          <NavLink to="/profile" className="sidebar-user" onClick={closeSidebar}>
            <div className="sidebar-avatar">{initials}</div>
            {!collapsed && (
              <div>
                <div className="sidebar-user-name">{user.name}</div>
                <div className="sidebar-user-role">{leaveOnly ? t('menu.ferie') : user.role}</div>
              </div>
            )}
          </NavLink>
          {!collapsed && (
            <button className="sidebar-logout" onClick={logout} title={t('menu.logout')}>
              ↪
            </button>
          )}
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
