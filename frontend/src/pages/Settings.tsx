import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { apiService } from '../services/api';
import '../styles/ProjectDetail.css';
import '../styles/Settings.css';
import { useT, tr } from '../i18n';

// ─── Types ────────────────────────────────────────────
interface UserItem {
  id: string;
  email: string;
  name: string;
  role: string;
  company_id?: string;
  created_at: string;
  can_view_revenue?: boolean;
}

interface ClientItem {
  id: string;
  name: string;
  country?: string;
}

interface CompanyItem {
  id: string;
  name: string;
}

interface Permission {
  id: string;
  user_id: string;
  client_id: string;
  company_id: string;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
}

interface FormData {
  name: string;
  email: string;
  password: string;
  role: string;
}

type Tab = 'users' | 'companies' | 'clients' | 'outlook' | 'todoist';

// ─── Component ────────────────────────────────────────
export const Settings: React.FC = () => {
  const { t } = useT();
  const { user } = useAuth();
  const { isOnline } = useOnlineStatus();

  const isMasterAdmin = user?.role === 'master_admin';
  const isAdminLevel = user?.role === 'admin' || user?.role === 'manager' || user?.role === 'master_admin';

  // I non-admin possono accedere solo alla tab Outlook (collegamento account personale)
  const [activeTab, setActiveTab] = useState<Tab>(isAdminLevel ? 'users' : 'outlook');

  // Dopo il redirect OAuth Microsoft (?ms=connected|error) apri la tab Outlook
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('ms')) setActiveTab('outlook');
    if (params.get('todoist')) setActiveTab('todoist');
  }, []);

  // Se l'utente non è admin/manager, forza una tab personale (le tab amministrative sono nascoste)
  useEffect(() => {
    if (user && !isAdminLevel) setActiveTab(prev => (prev === 'todoist' ? 'todoist' : 'outlook'));
  }, [user, isAdminLevel]);

  const hero = (
    <header className="pd-hero settings-hero">
      <div className="pd-hero-main">
        <div className="pd-hero-chips">
          <span className="pd-chip pd-chip-code">{isAdminLevel ? tr('Amministrazione') : tr('Account personale')}</span>
          {user?.email && <span className="pd-chip pd-chip-soft">{user.email}</span>}
        </div>
        <h1 className="pd-title">{t('page.settings')}</h1>
        <p className="pd-subtitle">
          {isAdminLevel ? tr('Utenti, fornitori, paesi e integrazioni') : tr('Collega i tuoi account Outlook e Todoist')}
        </p>
      </div>
    </header>
  );

  if (!isOnline) {
    return (
      <div className="pd-page settings-page">
        {hero}
        <p className="settings-offline-msg">
          {tr('Le impostazioni non sono disponibili offline. Connettiti a internet.')}
        </p>
      </div>
    );
  }

  return (
    <div className="pd-page settings-page">
      {hero}

      <div className="settings-tabs" role="tablist">
        {isAdminLevel && (
          <>
            <button
              className={`settings-tab ${activeTab === 'users' ? 'active' : ''}`}
              onClick={() => setActiveTab('users')}
            >
              {tr('Utenti')}
            </button>
            <button
              className={`settings-tab ${activeTab === 'companies' ? 'active' : ''}`}
              onClick={() => setActiveTab('companies')}
            >
              {tr('Fornitori')}
            </button>
            <button
              className={`settings-tab ${activeTab === 'clients' ? 'active' : ''}`}
              onClick={() => setActiveTab('clients')}
            >
              {tr('Paesi e accessi')}
            </button>
          </>
        )}
        <button
          className={`settings-tab ${activeTab === 'outlook' ? 'active' : ''}`}
          onClick={() => setActiveTab('outlook')}
        >
          Outlook
        </button>
        <button
          className={`settings-tab ${activeTab === 'todoist' ? 'active' : ''}`}
          onClick={() => setActiveTab('todoist')}
        >
          Todoist
        </button>
      </div>

      <div className="settings-content">
        {isAdminLevel && activeTab === 'users' && <UsersTab isMasterAdmin={!!isMasterAdmin} />}
        {isAdminLevel && activeTab === 'companies' && <CompanyAccessTab />}
        {isAdminLevel && activeTab === 'clients' && <ClientPermissionsTab />}
        {activeTab === 'outlook' && <OutlookTab />}
        {activeTab === 'todoist' && <TodoistTab />}
      </div>
    </div>
  );
};

// ─── Users Tab ────────────────────────────────────────
const UsersTab: React.FC<{ isMasterAdmin: boolean }> = ({ isMasterAdmin }) => {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [searchText, setSearchText] = useState('');
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ userId: string; email: string } | null>(null);
  const [resetPasswordId, setResetPasswordId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [formData, setFormData] = useState<FormData>({
    name: '', email: '', password: '', role: 'sales_rep',
  });

  useEffect(() => { loadUsers(); }, []);

  useEffect(() => {
    if (success) { const t = setTimeout(() => setSuccess(''), 5000); return () => clearTimeout(t); }
  }, [success]);
  useEffect(() => {
    if (error) { const t = setTimeout(() => setError(''), 5000); return () => clearTimeout(t); }
  }, [error]);

  const loadUsers = async () => {
    try {
      setLoading(true);
      const response = await apiService.getUsers();
      if (response.success) setUsers(response.data || []);
      else setError(response.error || tr('Impossibile caricare gli utenti'));
    } catch { setError(tr('Errore nel caricamento degli utenti')); } finally { setLoading(false); }
  };

  const handleFormChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setSuccess('');
    if (!formData.name || !formData.email || !formData.password) {
      setError(tr('Nome, email e password sono obbligatori')); return;
    }
    try {
      const response = await apiService.createUser(formData.email, formData.name, formData.password, formData.role);
      if (response.success) {
        setSuccess(tr('Utente creato'));
        setFormData({ name: '', email: '', password: '', role: 'sales_rep' });
        await loadUsers();
      } else setError(response.error || tr('Impossibile creare l\'utente'));
    } catch (err) { setError((err as Error).message || tr('Errore nella creazione dell\'utente')); }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUserId) return;
    setError(''); setSuccess('');
    if (!formData.name) { setError(tr('Il nome è obbligatorio')); return; }
    try {
      const response = await apiService.updateUser(editingUserId, { name: formData.name, role: formData.role });
      if (!response.success) { setError(response.error || tr('Impossibile aggiornare l\'utente')); return; }
      setSuccess(tr('Utente aggiornato'));
      resetForm();
      await loadUsers();
    } catch (err) { setError((err as Error).message || tr('Errore nell\'aggiornamento dell\'utente')); }
  };

  const handleEdit = (u: UserItem) => {
    setEditingUserId(u.id);
    setFormData({ name: u.name, email: u.email, password: '', role: u.role });
    setError(''); setSuccess('');
  };

  const handleDelete = async () => {
    if (!deleteConfirm) return;
    setError(''); setSuccess('');
    try {
      const response = await apiService.deleteUser(deleteConfirm.userId);
      if (response.success) {
        setSuccess(tr('Utente eliminato'));
        setDeleteConfirm(null);
        await loadUsers();
      } else setError(response.error || tr('Impossibile eliminare l\'utente'));
    } catch (err) { setError((err as Error).message || tr('Errore nell\'eliminazione dell\'utente')); }
  };

  const handleResetPassword = async () => {
    if (!editingUserId || !newPassword) return;
    setError(''); setSuccess('');
    try {
      const response = await apiService.changeUserPassword(editingUserId, newPassword);
      if (response.success) {
        setSuccess(tr('Password reimpostata'));
        setNewPassword('');
      } else setError(response.error || tr('Impossibile reimpostare la password'));
    } catch (err) { setError((err as Error).message || tr('Errore nella reimpostazione della password')); }
  };

  const handleToggleRevenue = async (userId: string, currentValue: boolean) => {
    const newValue = !currentValue;
    // Optimistic update
    setUsers(prev => prev.map(u => u.id === userId ? { ...u, can_view_revenue: newValue } : u));
    try {
      const res = await apiService.toggleRevenueAccess(userId, newValue);
      if (!res.success) {
        // Rollback
        setUsers(prev => prev.map(u => u.id === userId ? { ...u, can_view_revenue: currentValue } : u));
        setError(tr('Errore nel cambio accesso fatturato'));
      }
    } catch (err) {
      console.error('Toggle revenue error:', err);
      setUsers(prev => prev.map(u => u.id === userId ? { ...u, can_view_revenue: currentValue } : u));
      setError(tr('Errore nel cambio accesso fatturato'));
    }
  };

  const resetForm = () => {
    setEditingUserId(null);
    setFormData({ name: '', email: '', password: '', role: 'sales_rep' });
    setError(''); setSuccess('');
  };

  const filteredUsers = users
    .filter(u => u.email.toLowerCase().includes(searchText.toLowerCase()) || u.name.toLowerCase().includes(searchText.toLowerCase()))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  return (
    <>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <div className="settings-split">
        <section className="pd-card settings-form-panel" style={{ '--pd-accent': '#6F303A' } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>{editingUserId ? '✎' : '+'}</span>{editingUserId ? tr('Modifica utente') : tr('Crea nuovo utente')}</h3>
          <form onSubmit={editingUserId ? handleUpdate : handleCreate}>
            {editingUserId ? (
              <>
                <div className="form-group"><label>{tr('Email')}</label><input type="email" value={formData.email} disabled /></div>
                <div className="form-group"><label>{tr('Nome')}</label><input type="text" name="name" value={formData.name} onChange={handleFormChange} placeholder={tr('Nome e cognome')} /></div>
                <div className="form-group">
                  <label>{tr('Ruolo')}</label>
                  <select name="role" value={formData.role} onChange={handleFormChange}>
                    <option value="sales_rep">{tr('Agente')}</option>
                    <option value="manager">{tr('Manager')}</option>
                    <option value="admin">{tr('Admin')}</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                <div className="form-group"><label>{tr('Email')}</label><input type="email" name="email" value={formData.email} onChange={handleFormChange} placeholder={tr('utente@esempio.com')} /></div>
                <div className="form-group"><label>{tr('Nome')}</label><input type="text" name="name" value={formData.name} onChange={handleFormChange} placeholder={tr('Nome e cognome')} /></div>
                <div className="form-group">
                  <label>{tr('Password temporanea')}</label>
                  <input type="password" name="password" value={formData.password} onChange={handleFormChange} placeholder={tr('Minimo 8 caratteri')} />
                  <span className="form-hint">{tr('L\'utente può cambiarla dopo il primo accesso')}</span>
                </div>
                <div className="form-group">
                  <label>{tr('Ruolo')}</label>
                  <select name="role" value={formData.role} onChange={handleFormChange}>
                    <option value="sales_rep">{tr('Agente')}</option>
                    <option value="manager">{tr('Manager')}</option>
                    <option value="admin">{tr('Admin')}</option>
                  </select>
                </div>
              </>
            )}
            <div className="settings-form-actions">
              {editingUserId && <button type="button" className="pd-btn" onClick={resetForm}>{tr('Annulla')}</button>}
              <button type="submit" className="pd-btn pd-btn-primary">{editingUserId ? tr('Salva modifiche') : tr('Crea utente')}</button>
            </div>
          </form>

          {editingUserId && (
            <div className="reset-password-section">
              <h4>{tr('Reimposta password')}</h4>
              <div className="form-group">
                <input
                  type="password"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  placeholder={tr('Nuova password temporanea')}
                />
              </div>
              <button
                className="btn btn-warning btn-small"
                onClick={handleResetPassword}
                disabled={!newPassword}
              >
                {tr('Reimposta password')}
              </button>
            </div>
          )}
        </section>

        <section className="pd-panel settings-table-panel" style={{ '--pd-accent': '#AF6047' } as React.CSSProperties}>
          <div className="pd-panel-head">
            <h2>{tr('Utenti')}<span className="pd-panel-extra">{filteredUsers.length}</span></h2>
          </div>
          <div className="settings-table-controls">
            <input type="text" placeholder={tr('Cerca per email o nome...')} value={searchText} onChange={e => setSearchText(e.target.value)} className="settings-search" />
            {editingUserId && <button className="pd-btn pd-btn-primary pd-btn-sm" onClick={resetForm}>+ {tr('Nuovo utente')}</button>}
          </div>

          {loading ? <p className="settings-loading">{tr('Caricamento utenti...')}</p> : filteredUsers.length === 0 ? <p className="settings-empty">{tr('Nessun utente trovato')}</p> : (
            <div className="settings-table-scroll">
            <table className="settings-table">
              <thead><tr><th>{tr('Nome')} / {tr('Email')}</th><th>{tr('Ruolo')}</th>{isMasterAdmin && <th>{tr('Fatturato')}</th>}<th>{tr('Azioni')}</th></tr></thead>
              <tbody>
                {filteredUsers.map(u => (
                  <tr key={u.id}>
                    <td className="settings-user-cell"><strong>{u.name}</strong><small>{u.email}</small></td>
                    <td><span className={`role-badge role-${u.role}`}>{u.role === 'master_admin' ? tr('Master Admin') : u.role}</span></td>
                    {isMasterAdmin && (
                      <td>
                        {u.role === 'master_admin' ? (
                          <span className="revenue-access-badge active">{tr('Sempre')}</span>
                        ) : u.role === 'admin' ? (
                          <button
                            type="button"
                            className={`toggle-btn ${u.can_view_revenue ? 'active' : ''}`}
                            onClick={(e) => { e.stopPropagation(); handleToggleRevenue(u.id, !!u.can_view_revenue); }}
                          >
                            <span className="toggle-btn-knob" />
                          </button>
                        ) : (
                          <span className="revenue-access-badge">–</span>
                        )}
                      </td>
                    )}
                    <td className="settings-actions">
                      <button className="btn btn-small btn-info-outline" onClick={() => handleEdit(u)}>{tr('Modifica')}</button>
                      <button className="btn btn-small btn-danger-outline" onClick={() => setDeleteConfirm({ userId: u.id, email: u.email })}>{tr('Elimina')}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </section>
      </div>

      {deleteConfirm && (
        <div className="modal-overlay">
          <div className="modal">
            <h2>{tr('Conferma eliminazione')}</h2>
            <p>{tr('Vuoi davvero eliminare')} <strong>{deleteConfirm.email}</strong>? {tr('Verranno eliminati anche tutti i dati collegati.')}</p>
            <div className="modal-actions">
              <button className="pd-btn" onClick={() => setDeleteConfirm(null)}>{tr('Annulla')}</button>
              <button className="btn btn-danger" onClick={handleDelete}>{tr('Elimina utente')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

// ─── Company Access Tab (NEW: uses area-based system) ──────
const CompanyAccessTab: React.FC = () => {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [userCompanyIds, setUserCompanyIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => { loadData(); }, []);
  useEffect(() => {
    if (success) { const t = setTimeout(() => setSuccess(''), 4000); return () => clearTimeout(t); }
  }, [success]);

  const loadData = async () => {
    try {
      setLoading(true);
      const [usersRes, companiesRes] = await Promise.all([
        apiService.getUsers(),
        apiService.getCompanies(),
      ]);
      if (usersRes.success) setUsers((usersRes.data || []).filter((u: UserItem) => u.role === 'sales_rep' || u.role === 'manager'));
      if (companiesRes.success) setCompanies(companiesRes.data || []);
    } catch { setError(tr('Errore nel caricamento dei dati')); } finally { setLoading(false); }
  };

  const loadUserAreas = async (userId: string) => {
    if (!userId) { setUserCompanyIds([]); return; }
    try {
      const res = await apiService.getUserAreas(userId);
      if (res.success && res.data) {
        setUserCompanyIds(res.data.companies?.map((c: any) => c.id) || []);
      }
    } catch { setError(tr('Errore nel caricamento delle aree dell\'utente')); }
  };

  const handleUserChange = (userId: string) => {
    setSelectedUserId(userId);
    loadUserAreas(userId);
  };

  const handleToggleCompany = (companyId: string) => {
    setUserCompanyIds(prev =>
      prev.includes(companyId) ? prev.filter(id => id !== companyId) : [...prev, companyId]
    );
  };

  const handleSave = async () => {
    if (!selectedUserId) return;
    setSaving(true);
    try {
      // Get current countries (preserve them)
      const areasRes = await apiService.getUserAreas(selectedUserId);
      const currentCountries = areasRes.data?.countries || [];
      await apiService.setUserAreas(selectedUserId, { companyIds: userCompanyIds, countries: currentCountries });
      setSuccess(tr('Accesso ai fornitori salvato'));
    } catch { setError(tr('Errore nel salvataggio')); } finally { setSaving(false); }
  };

  if (loading) return <p className="settings-loading">{tr('Caricamento...')}</p>;

  return (
    <>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <section className="pd-panel settings-access-panel" style={{ '--pd-accent': '#A46F37' } as React.CSSProperties}>
      <div className="pd-panel-head">
        <h2>{tr('Fornitori')}</h2>
      </div>
      <div className="ca-header">
        <div className="form-group">
          <label>{tr('Seleziona utente')}</label>
          <select value={selectedUserId} onChange={e => handleUserChange(e.target.value)} className="ca-user-select">
            <option value="">{tr('Scegli un utente...')}</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
          </select>
        </div>
      </div>

      {!selectedUserId ? (
        <p className="settings-empty">{tr('Seleziona un utente per gestire i suoi fornitori')}</p>
      ) : (
        <>
          <p className="ca-hint">
            {tr('Seleziona i fornitori che questo utente rappresenta. L\'accesso ai clienti si calcola automaticamente da fornitori + paesi.')}
          </p>
          <div className="ca-grid">
            {companies.map(company => {
              const hasAccess = userCompanyIds.includes(company.id);
              return (
                <div key={company.id} className={`ca-card${hasAccess ? ' active' : ''}`}>
                  <div className="ca-card-info">
                    <div className="ca-card-name">{company.name}</div>
                  </div>
                  <button
                    className={`ca-toggle${hasAccess ? ' on' : ''}`}
                    onClick={() => handleToggleCompany(company.id)}
                    disabled={saving}
                  >
                    <span className="ca-toggle-track">
                      <span className="ca-toggle-thumb" />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
          <div className="settings-save-bar">
            <span className="settings-save-count">
              {userCompanyIds.length === 1 ? tr('1 fornitore selezionato') : tr('{n} fornitori selezionati', { n: userCompanyIds.length })}
            </span>
            <button className="pd-btn pd-btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? tr('Salvataggio...') : tr('Salva accesso fornitori')}
            </button>
          </div>
        </>
      )}
      </section>
    </>
  );
};

// ─── Country Access Tab (NEW: uses area-based system) ──────
const ClientPermissionsTab: React.FC = () => {
  const [users, setUsers] = useState<UserItem[]>([]);
  const [allCountries, setAllCountries] = useState<string[]>([]);
  const [selectedUserId, setSelectedUserId] = useState('');
  const [userCountries, setUserCountries] = useState<string[]>([]);
  const [visibleClients, setVisibleClients] = useState<any[]>([]);
  const [deniedClients, setDeniedClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => { loadData(); }, []);
  useEffect(() => {
    if (success) { const t = setTimeout(() => setSuccess(''), 4000); return () => clearTimeout(t); }
  }, [success]);

  const loadData = async () => {
    try {
      setLoading(true);
      const [usersRes, countriesRes] = await Promise.all([
        apiService.getUsers(),
        apiService.getAdminCountries(),
      ]);
      if (usersRes.success) setUsers((usersRes.data || []).filter((u: UserItem) => u.role === 'sales_rep' || u.role === 'manager'));
      if (countriesRes.success) setAllCountries(countriesRes.data || []);
    } catch { setError(tr('Errore nel caricamento dei dati')); } finally { setLoading(false); }
  };

  const loadUserData = async (userId: string) => {
    if (!userId) { setUserCountries([]); setVisibleClients([]); setDeniedClients([]); return; }
    try {
      const [areasRes, clientsRes, overridesRes] = await Promise.all([
        apiService.getUserAreas(userId),
        apiService.getUserVisibleClients(userId),
        apiService.getUserOverrides(userId),
      ]);
      if (areasRes.success && areasRes.data) {
        setUserCountries(areasRes.data.countries || []);
      }
      if (clientsRes.success) {
        setVisibleClients(clientsRes.data || []);
      }
      if (overridesRes.success) {
        setDeniedClients((overridesRes.data || []).filter((o: any) => o.override_type === 'deny'));
      }
    } catch { setError(tr('Errore nel caricamento dei dati dell\'utente')); }
  };

  const handleUserChange = (userId: string) => {
    setSelectedUserId(userId);
    loadUserData(userId);
  };

  const handleToggleCountry = (country: string) => {
    setUserCountries(prev =>
      prev.includes(country) ? prev.filter(c => c !== country) : [...prev, country]
    );
  };

  const handleSave = async () => {
    if (!selectedUserId) return;
    setSaving(true);
    try {
      // Get current companies (preserve them)
      const areasRes = await apiService.getUserAreas(selectedUserId);
      const currentCompanyIds = areasRes.data?.companies?.map((c: any) => c.id) || [];
      await apiService.setUserAreas(selectedUserId, { companyIds: currentCompanyIds, countries: userCountries });
      // Reload visible clients and overrides
      const [clientsRes, overridesRes] = await Promise.all([
        apiService.getUserVisibleClients(selectedUserId),
        apiService.getUserOverrides(selectedUserId),
      ]);
      if (clientsRes.success) setVisibleClients(clientsRes.data || []);
      if (overridesRes.success) setDeniedClients((overridesRes.data || []).filter((o: any) => o.override_type === 'deny'));
      setSuccess(tr('Accesso ai paesi salvato'));
    } catch { setError(tr('Errore nel salvataggio')); } finally { setSaving(false); }
  };

  if (loading) return <p className="settings-loading">{tr('Caricamento...')}</p>;

  return (
    <>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <section className="pd-panel settings-access-panel" style={{ '--pd-accent': '#94CCCF' } as React.CSSProperties}>
      <div className="pd-panel-head">
        <h2>{tr('Paesi e accessi')}</h2>
      </div>
      <div className="cp-header">
        <div className="form-group">
          <label>{tr('Seleziona utente')}</label>
          <select value={selectedUserId} onChange={e => handleUserChange(e.target.value)} className="cp-user-select">
            <option value="">{tr('Scegli un utente...')}</option>
            {users.map(u => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
          </select>
        </div>
      </div>

      {!selectedUserId ? (
        <p className="settings-empty">{tr('Seleziona un utente per gestire i suoi paesi')}</p>
      ) : (
        <>
          <p className="cp-hint">{tr('Seleziona i paesi che questo utente segue. Insieme ai fornitori, determinano quali clienti può vedere.')}</p>

          <div className="ca-grid">
            {allCountries.map(country => {
              const isActive = userCountries.includes(country);
              return (
                <div key={country} className={`ca-card${isActive ? ' active' : ''}`}>
                  <div className="ca-card-info">
                    <div className="ca-card-name">{country}</div>
                  </div>
                  <button
                    className={`ca-toggle${isActive ? ' on' : ''}`}
                    onClick={() => handleToggleCountry(country)}
                    disabled={saving}
                  >
                    <span className="ca-toggle-track">
                      <span className="ca-toggle-thumb" />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>

          <div className="settings-save-bar">
            <span className="settings-save-count">
              {userCountries.length === 1 ? tr('1 paese selezionato') : tr('{n} paesi selezionati', { n: userCountries.length })}
            </span>
            <button className="pd-btn pd-btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? tr('Salvataggio...') : tr('Salva accesso paesi')}
            </button>
          </div>

          {visibleClients.length > 0 && (
            <div style={{ marginTop: '1.5rem' }}>
              <h4 style={{ fontSize: '0.875rem', marginBottom: '0.5rem', color: 'var(--color-text-secondary)' }}>
                {visibleClients.length === 1 ? tr('Accesso calcolato: 1 cliente visibile') : tr('Accesso calcolato: {n} clienti visibili', { n: visibleClients.length })}
                <span style={{ fontSize: '0.75rem', fontWeight: 400, color: 'var(--color-text-tertiary)', marginLeft: '0.5rem' }}>
                  {tr('(clicca ✕ per negare l\'accesso)')}
                </span>
              </h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                {visibleClients.map((c: any) => (
                  <span key={c.id} style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.375rem',
                    padding: '0.25rem 0.375rem 0.25rem 0.625rem', borderRadius: '9999px', fontSize: '0.75rem',
                    background: 'rgba(111, 48, 58, 0.08)', color: '#6F303A', border: '1px solid rgba(111, 48, 58, 0.15)',
                  }}>
                    {c.name} ({c.country})
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(tr('Togliere {name} dall\'accesso di questo utente?', { name: c.name }))) return;
                        try {
                          await apiService.addUserOverride(selectedUserId, c.id, 'deny');
                          const [vRes, oRes] = await Promise.all([
                            apiService.getUserVisibleClients(selectedUserId),
                            apiService.getUserOverrides(selectedUserId),
                          ]);
                          if (vRes.success) setVisibleClients(vRes.data || []);
                          if (oRes.success) setDeniedClients((oRes.data || []).filter((o: any) => o.override_type === 'deny'));
                          setSuccess(tr('{name} tolto dall\'accesso', { name: c.name }));
                        } catch { setError(tr('Errore nel togliere il cliente')); }
                      }}
                      style={{
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        width: '16px', height: '16px', borderRadius: '50%', border: 'none',
                        background: 'rgba(175, 96, 71, 0.12)', color: '#AF6047', fontSize: '0.625rem',
                        cursor: 'pointer', padding: 0, lineHeight: 1, fontWeight: 700,
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={e => { (e.target as HTMLElement).style.background = 'rgba(175, 96, 71, 0.25)'; }}
                      onMouseLeave={e => { (e.target as HTMLElement).style.background = 'rgba(175, 96, 71, 0.12)'; }}
                      title={tr('Nega l\'accesso a {name}', { name: c.name })}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {deniedClients.length > 0 && (
            <div style={{ marginTop: '1.25rem' }}>
              <h4 style={{ fontSize: '0.875rem', marginBottom: '0.5rem', color: '#AF6047' }}>
                {tr('Clienti negati: {n}', { n: deniedClients.length })}
                <span style={{ fontSize: '0.75rem', fontWeight: 400, color: 'var(--color-text-tertiary)', marginLeft: '0.5rem' }}>
                  {tr('(clicca + per ripristinare l\'accesso)')}
                </span>
              </h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.375rem' }}>
                {deniedClients.map((o: any) => (
                  <span key={o.id} style={{
                    display: 'inline-flex', alignItems: 'center', gap: '0.375rem',
                    padding: '0.25rem 0.375rem 0.25rem 0.625rem', borderRadius: '9999px', fontSize: '0.75rem',
                    background: 'rgba(175, 96, 71, 0.08)', color: '#AF6047', border: '1px solid rgba(175, 96, 71, 0.15)',
                    textDecoration: 'line-through',
                  }}>
                    {o.client?.name || o.client_id?.substring(0, 8)}
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiService.removeUserOverride(selectedUserId, o.client_id);
                          const [vRes, oRes] = await Promise.all([
                            apiService.getUserVisibleClients(selectedUserId),
                            apiService.getUserOverrides(selectedUserId),
                          ]);
                          if (vRes.success) setVisibleClients(vRes.data || []);
                          if (oRes.success) setDeniedClients((oRes.data || []).filter((x: any) => x.override_type === 'deny'));
                          setSuccess(tr('{name} ripristinato', { name: o.client?.name || tr('Cliente') }));
                        } catch { setError(tr('Errore nel ripristino del cliente')); }
                      }}
                      style={{
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                        width: '16px', height: '16px', borderRadius: '50%', border: 'none',
                        background: 'rgba(122, 126, 58, 0.15)', color: '#5F6330', fontSize: '0.75rem',
                        cursor: 'pointer', padding: 0, lineHeight: 1, fontWeight: 700,
                      }}
                      onMouseEnter={e => { (e.target as HTMLElement).style.background = 'rgba(122, 126, 58, 0.3)'; }}
                      onMouseLeave={e => { (e.target as HTMLElement).style.background = 'rgba(122, 126, 58, 0.15)'; }}
                      title={tr('Ripristina accesso')}
                    >
                      +
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      </section>
    </>
  );
};

// ─── Outlook Tab ──────────────────────────────────────
const OutlookTab: React.FC = () => {
  const [status, setStatus] = useState<{ connected: boolean; email: string | null; configured: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiService.getMicrosoftStatus();
      if (res.success && res.data) setStatus(res.data);
      else setError(res.error || tr('Errore nel caricamento dello stato'));
    } catch {
      setError(tr('Errore nel caricamento dello stato Outlook'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  // Feedback dal redirect OAuth (?ms=connected | ?ms=error&reason=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ms = params.get('ms');
    if (ms === 'connected') setSuccess(tr('Account Outlook collegato con successo'));
    else if (ms === 'error') setError(tr('Collegamento fallito: {reason}', { reason: decodeURIComponent(params.get('reason') || tr('errore sconosciuto')) }));
    if (ms) window.history.replaceState({}, '', window.location.pathname);
  }, []);

  const handleConnect = async () => {
    setError(''); setSuccess(''); setWorking(true);
    try {
      const res = await apiService.connectMicrosoft();
      if (res.success && res.data?.url) {
        window.location.href = res.data.url; // redirect al login Microsoft
      } else {
        setError(res.error || tr('Impossibile avviare il collegamento'));
        setWorking(false);
      }
    } catch (e: any) {
      setError(e?.response?.data?.error || tr('Integrazione Microsoft non configurata sul server'));
      setWorking(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm(tr('Scollegare l’account Outlook?'))) return;
    setError(''); setSuccess(''); setWorking(true);
    try {
      const res = await apiService.disconnectMicrosoft();
      if (res.success) { setSuccess(tr('Account Outlook scollegato')); await loadStatus(); }
      else setError(res.error || tr('Errore durante lo scollegamento'));
    } catch {
      setError(tr('Errore durante lo scollegamento'));
    } finally {
      setWorking(false);
    }
  };

  if (loading) return <p className="settings-loading">{tr('Caricamento...')}</p>;

  return (
    <>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <section className="pd-card settings-integration" style={{ '--pd-accent': '#6F303A' } as React.CSSProperties}>
        <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>O</span>{tr('Integrazione Outlook')}</h3>
        <p className="settings-integration-text">
          {tr('Collega il tuo account Microsoft per creare automaticamente')} <strong>{tr('bozze in Outlook')}</strong> {tr('con il PDF del report già allegato. La bozza non viene inviata: la apri, controlli il destinatario e invii tu.')}
        </p>

        {status && !status.configured && (
          <div className="alert alert-error settings-integration-alert">
            {tr("L'integrazione Microsoft non è ancora configurata sul server (mancano le credenziali). Contatta l'amministratore.")}
          </div>
        )}

        <div className="settings-integration-box">
          {status?.connected ? (
            <div className="settings-integration-row">
              <div>
                <div className="pd-status ok"><i />{tr('Collegato')}</div>
                <div className="settings-integration-email">{status.email || tr('Account Microsoft')}</div>
              </div>
              <button className="btn btn-danger-outline" onClick={handleDisconnect} disabled={working}>
                {working ? tr('Attendere...') : tr('Scollega')}
              </button>
            </div>
          ) : (
            <div className="settings-integration-row">
              <div className="settings-integration-none"><span className="pd-status"><i />{tr('Nessun account collegato.')}</span></div>
              <button className="pd-btn pd-btn-primary" onClick={handleConnect} disabled={working || !status?.configured}>
                {working ? tr('Reindirizzamento...') : tr('Collega Outlook')}
              </button>
            </div>
          )}
        </div>
      </section>
    </>
  );
};

// ─── Todoist Tab ──────────────────────────────────────
const TodoistTab: React.FC = () => {
  const [status, setStatus] = useState<{ connected: boolean; email: string | null; configured: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadStatus = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiService.getTodoistStatus();
      if (res.success && res.data) setStatus(res.data);
      else setError(res.error || tr('Errore nel caricamento dello stato'));
    } catch {
      setError(tr('Errore nel caricamento dello stato Todoist'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  // Feedback dal redirect OAuth (?todoist=connected | ?todoist=error&reason=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('todoist');
    if (t === 'connected') setSuccess(tr('Todoist collegato. I tuoi task aperti vengono inviati in background.'));
    else if (t === 'error') setError(tr('Collegamento fallito: {reason}', { reason: decodeURIComponent(params.get('reason') || tr('errore sconosciuto')) }));
    if (t) window.history.replaceState({}, '', window.location.pathname);
  }, []);

  const handleConnect = async () => {
    setError(''); setSuccess(''); setWorking(true);
    try {
      const res = await apiService.connectTodoist();
      if (res.success && res.data?.url) {
        window.location.href = res.data.url; // redirect all'autorizzazione Todoist
      } else {
        setError(res.error || tr('Impossibile avviare il collegamento'));
        setWorking(false);
      }
    } catch (e: any) {
      setError(e?.response?.data?.error || tr('Integrazione Todoist non configurata sul server'));
      setWorking(false);
    }
  };

  const handleSync = async () => {
    setError(''); setSuccess(''); setWorking(true);
    try {
      const res = await apiService.syncTodoist();
      if (res.success) setSuccess(tr('Sincronizzazione avviata: i task aperti mancanti arriveranno su Todoist a breve.'));
      else setError(res.error || tr('Errore durante la sincronizzazione'));
    } catch {
      setError(tr('Errore durante la sincronizzazione'));
    } finally {
      setWorking(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm(tr('Scollegare Todoist? I task già presenti su Todoist restano lì ma non verranno più sincronizzati.'))) return;
    setError(''); setSuccess(''); setWorking(true);
    try {
      const res = await apiService.disconnectTodoist();
      if (res.success) { setSuccess(tr('Todoist scollegato')); await loadStatus(); }
      else setError(res.error || tr('Errore durante lo scollegamento'));
    } catch {
      setError(tr('Errore durante lo scollegamento'));
    } finally {
      setWorking(false);
    }
  };

  if (loading) return <p className="settings-loading">{tr('Caricamento...')}</p>;

  return (
    <>
      {error && <div className="alert alert-error">{error}</div>}
      {success && <div className="alert alert-success">{success}</div>}

      <section className="pd-card settings-integration" style={{ '--pd-accent': '#B0AF6A' } as React.CSSProperties}>
        <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>T</span>{tr('Integrazione Todoist')}</h3>
        <p className="settings-integration-text">
          {tr('Collega il tuo account Todoist per avere i')} <strong>{tr('task assegnati a te')}</strong> {tr('anche su Todoist, in progetti "Visit Tracker". La sincronizzazione è nei due sensi: se completi, modifichi o crei un task in quei progetti su Todoist, Visit Tracker si aggiorna.')}
        </p>
        <ul className="settings-integration-list">
          <li>{tr('Priorità bassa / media / alta → P3 / P2 / P1')}</li>
          <li>{tr('"In corso" → etichetta')} <code>in-corso</code></li>
          <li>{tr('Cliente, azienda e link alla scheda vengono aggiunti alla descrizione')}</li>
          <li>{tr('Gli allegati restano solo in Visit Tracker')}</li>
        </ul>

        {status && !status.configured && (
          <div className="alert alert-error settings-integration-alert">
            {tr("L'integrazione Todoist non è ancora configurata sul server (mancano le credenziali). Contatta l'amministratore.")}
          </div>
        )}

        <div className="settings-integration-box">
          {status?.connected ? (
            <div className="settings-integration-row">
              <div>
                <div className="pd-status ok"><i />{tr('Collegato')}</div>
                <div className="settings-integration-email">{status.email || tr('Account Todoist')}</div>
              </div>
              <div className="settings-integration-actions">
                <button className="pd-btn pd-btn-sm" onClick={handleSync} disabled={working}>
                  {tr('Sincronizza ora')}
                </button>
                <button
                  className="pd-btn pd-btn-sm"
                  onClick={handleConnect}
                  disabled={working}
                  title={tr("Rinnova l'autorizzazione senza perdere i collegamenti dei task")}
                >
                  {tr('Ricollega')}
                </button>
                <button className="btn btn-danger-outline" onClick={handleDisconnect} disabled={working}>
                  {working ? tr('Attendere...') : tr('Scollega')}
                </button>
              </div>
            </div>
          ) : (
            <div className="settings-integration-row">
              <div className="settings-integration-none"><span className="pd-status"><i />{tr('Nessun account collegato.')}</span></div>
              <button className="pd-btn pd-btn-primary" onClick={handleConnect} disabled={working || !status?.configured}>
                {working ? tr('Reindirizzamento...') : tr('Collega Todoist')}
              </button>
            </div>
          )}
        </div>
      </section>
    </>
  );
};

export default Settings;
