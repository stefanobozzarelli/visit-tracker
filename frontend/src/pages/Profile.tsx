import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { useT, LANGUAGES, Lang } from '../i18n';
import '../styles/ProjectDetail.css';
import '../styles/Profile.css';

export const Profile: React.FC = () => {
  const { user } = useAuth();
  const { t, lang, setLang } = useT();
  const [langMsg, setLangMsg] = useState('');
  const [inboundAddr, setInboundAddr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [google, setGoogle] = useState<{ configured: boolean; connected: boolean; email: string | null } | null>(null);
  const [googleMsg, setGoogleMsg] = useState(() => new URLSearchParams(window.location.search).get('google') || '');
  const loadGoogle = () => apiService.googleStatus().then(setGoogle).catch(() => setGoogle(null));
  useEffect(() => { loadGoogle(); }, []);
  const connectGoogle = async () => {
    try { window.location.href = await apiService.googleConnectUrl('/profile'); } catch { setGoogleMsg('error'); }
  };
  const disconnectGoogle = async () => {
    if (!window.confirm(t('profile.google-disconnect-confirm'))) return;
    try { await apiService.googleDisconnect(); setGoogleMsg(''); loadGoogle(); } catch { setGoogleMsg('error'); }
  };
  useEffect(() => {
    apiService.getInboundEmailInfo().then(r => setInboundAddr(r.address)).catch(() => setInboundAddr(null));
  }, []);

  const changeLanguage = async (l: Lang) => {
    setLangMsg('');
    try { await setLang(l); setLangMsg('ok'); }
    catch { setLangMsg('error'); }
  };

  // Profile
  const [name, setName] = useState(user?.name || '');
  const [profileSuccess, setProfileSuccess] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileLoading, setProfileLoading] = useState(false);

  // Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(''); setProfileSuccess('');
    if (!name.trim()) { setProfileError(t('profile.name-required')); return; }
    try {
      setProfileLoading(true);
      const res = await apiService.updateProfile({ name: name.trim() });
      if (res.success) {
        setProfileSuccess(t('profile.updated'));
        // Update local storage user data
        const stored = localStorage.getItem('user');
        if (stored) {
          const userData = JSON.parse(stored);
          userData.name = name.trim();
          localStorage.setItem('user', JSON.stringify(userData));
        }
      } else {
        setProfileError(res.error || t('profile.update-error'));
      }
    } catch (err) {
      setProfileError((err as Error).message || t('profile.update-error'));
    } finally {
      setProfileLoading(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(''); setPasswordSuccess('');
    if (!currentPassword || !newPassword) {
      setPasswordError(t('profile.password-required')); return;
    }
    if (newPassword.length < 8) {
      setPasswordError(t('profile.password-short')); return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t('profile.password-mismatch')); return;
    }
    try {
      setPasswordLoading(true);
      const res = await apiService.changeMyPassword(currentPassword, newPassword);
      if (res.success) {
        setPasswordSuccess(t('profile.password-changed'));
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        setPasswordError(res.error || t('profile.password-error'));
      }
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || t('profile.password-error');
      setPasswordError(msg);
    } finally {
      setPasswordLoading(false);
    }
  };

  const initials = (user?.name || user?.email || '?')
    .split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase()).join('');
  const roleLabel = user?.role === 'master_admin' ? 'Master Admin' : (user?.role || '');

  return (
    <div className="pd-page profile-page">
      <header className="pd-hero profile-hero">
        <div className="profile-hero-id">
          <div className="profile-avatar" aria-hidden>{initials}</div>
          <div className="pd-hero-main">
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-code">{t('profile.title')}</span>
              {roleLabel && <span className="pd-chip pd-chip-soft">{roleLabel}</span>}
            </div>
            <h1 className="pd-title">{user?.name || t('profile.title')}</h1>
            <p className="pd-subtitle">{user?.email ? `${user.email} · ` : ''}{t('profile.subtitle')}</p>
          </div>
        </div>
      </header>

      <div className="pd-grid profile-grid">
        {/* Profile Info */}
        <section className="pd-card profile-section" style={{ '--pd-accent': '#6F303A' } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{t('profile.info')}</h3>
          {profileError && <div className="profile-alert error">{profileError}</div>}
          {profileSuccess && <div className="profile-alert success">{profileSuccess}</div>}

          <form onSubmit={handleProfileUpdate}>
            <div className="profile-form-group">
              <label>{t('profile.email')}</label>
              <input type="email" value={user?.email || ''} disabled />
              <span className="profile-hint">{t('profile.email-hint')}</span>
            </div>
            <div className="profile-form-group">
              <label>{t('profile.role')}</label>
              <input type="text" value={user?.role || ''} disabled />
            </div>
            <div className="profile-form-group">
              <label>{t('profile.name')}</label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder={t('profile.name-placeholder')}
              />
            </div>
            <div className="profile-actions">
              <button type="submit" className="pd-btn pd-btn-primary" disabled={profileLoading}>
                {profileLoading ? t('common.saving') : t('common.save')}
              </button>
            </div>
          </form>
        </section>

        {/* Change Password */}
        <section className="pd-card profile-section" style={{ '--pd-accent': '#AF6047' } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>●</span>{t('profile.password')}</h3>
          {passwordError && <div className="profile-alert error">{passwordError}</div>}
          {passwordSuccess && <div className="profile-alert success">{passwordSuccess}</div>}

          <form onSubmit={handlePasswordChange}>
            <div className="profile-form-group">
              <label>{t('profile.current-password')}</label>
              <input
                type="password"
                value={currentPassword}
                onChange={e => setCurrentPassword(e.target.value)}
                placeholder={t('profile.current-password-placeholder')}
              />
            </div>
            <div className="profile-form-group">
              <label>{t('profile.new-password')}</label>
              <input
                type="password"
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder={t('profile.new-password-placeholder')}
              />
            </div>
            <div className="profile-form-group">
              <label>{t('profile.confirm-password')}</label>
              <input
                type="password"
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder={t('profile.confirm-password-placeholder')}
              />
            </div>
            <div className="profile-actions">
              <button type="submit" className="pd-btn pd-btn-primary" disabled={passwordLoading}>
                {passwordLoading ? t('profile.changing') : t('profile.password')}
              </button>
            </div>
          </form>
        </section>

        {/* Personal forwarding address: emails sent here become task proposals for this user */}
        {inboundAddr && (
          <section className="pd-card pd-card-wide profile-section" style={{ '--pd-accent': '#6F303A' } as React.CSSProperties}>
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>➜</span>{t('profile.inbound')}</h3>
            <div className="profile-inbound">
              <a href={`mailto:${inboundAddr}`}>{inboundAddr}</a>
              <button type="button" className="pd-btn pd-btn-sm" onClick={() => {
                navigator.clipboard?.writeText(inboundAddr); setCopied(true); setTimeout(() => setCopied(false), 1500);
              }}>{copied ? t('profile.copied') : t('profile.copy')}</button>
            </div>
            <span className="profile-hint">{t('profile.inbound-hint')}</span>
          </section>
        )}

        {/* Google Calendar: due dates of Da Fare as events in the user's own calendars */}
        {google?.configured && (
          <section className="pd-card pd-card-wide profile-section" style={{ '--pd-accent': '#AF6047' } as React.CSSProperties}>
            <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>📅</span>{t('profile.google')}</h3>
            {googleMsg === 'ok' && <div className="profile-alert success">{t('profile.google-ok')}</div>}
            {(googleMsg === 'error' || googleMsg === 'denied') && <div className="profile-alert error">{t('profile.google-error')}</div>}
            <div className="profile-inbound">
              {google.connected ? (
                <>
                  <span>{t('profile.google-connected')}{google.email ? `: ${google.email}` : ''}</span>
                  <button type="button" className="pd-btn pd-btn-sm" onClick={disconnectGoogle}>{t('profile.google-disconnect')}</button>
                </>
              ) : (
                <button type="button" className="pd-btn pd-btn-primary pd-btn-sm" onClick={connectGoogle}>{t('profile.google-connect')}</button>
              )}
            </div>
            <span className="profile-hint">{t('profile.google-hint')}</span>
          </section>
        )}

        {/* Language: saved on the user, so it follows them on every device */}
        <section className="pd-card pd-card-wide profile-section" style={{ '--pd-accent': '#94CCCF' } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◎</span>{t('profile.language')}</h3>
          {langMsg === 'ok' && <div className="profile-alert success">{t('profile.language-saved')}</div>}
          {langMsg === 'error' && <div className="profile-alert error">{t('profile.update-error')}</div>}
          <div className="profile-form-group profile-lang">
            <label>{t('profile.language')}</label>
            <select value={lang} onChange={e => changeLanguage(e.target.value as Lang)}>
              {LANGUAGES.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
            <span className="profile-hint">{t('profile.language-hint')}</span>
          </div>
        </section>
      </div>
    </div>
  );
};

export default Profile;
