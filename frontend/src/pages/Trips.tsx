import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import '../styles/Trips.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/ListChrome.css';
import '../styles/restyle/Trips.css';
import { useT, tr } from '../i18n';

interface TripData {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  destination?: string;
  notes?: string;
  days: any[];
  created_at: string;
  user?: { id: string; name: string; email: string };
}

const DAY_NAMES_IT = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

function generateDays(startDate: string, endDate: string): any[] {
  const days: any[] = [];
  const start = new Date(startDate + 'T00:00:00');
  const end = new Date(endDate + 'T00:00:00');
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    days.push({
      id: `d${Date.now()}_${days.length}`,
      date: `${year}-${month}-${day}`,
      dayOfWeek: DAY_NAMES_IT[d.getDay()],
      location: '',
      hotel: '',
      hotelStatus: 'programmato',
      notes: '',
      flights: [],
      appointments: [],
    });
  }
  return days;
}

function formatDateRange(startDate: string, endDate: string): string {
  const opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
  const s = new Date(startDate + 'T00:00:00').toLocaleDateString('it-IT', opts);
  const e = new Date(endDate + 'T00:00:00').toLocaleDateString('it-IT', opts);
  return `${s} — ${e}`;
}

function countStats(trip: TripData) {
  const flights = trip.days.reduce((s: number, d: any) => s + (d.flights?.length || 0), 0);
  const hotels = new Set(trip.days.map((d: any) => d.hotel).filter(Boolean)).size;
  const apts = trip.days.reduce((s: number, d: any) => s + (d.appointments?.length || 0), 0);
  return { flights, hotels, apts };
}

export const Trips: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin';
  const [trips, setTrips] = useState<TripData[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingTrip, setEditingTrip] = useState<TripData | null>(null);
  const [showPast, setShowPast] = useState(false);

  // Form state
  const [form, setForm] = useState({
    name: '',
    destination: '',
    startDate: '',
    endDate: '',
    notes: '',
    autoGenDays: true,
  });

  const loadTrips = async () => {
    try {
      const res = await (apiService as any).getTrips();
      if (res.success) setTrips(res.data || []);
    } catch (e) {
      console.error('Failed to load trips:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTrips();
  }, []);

  const openNew = () => {
    setEditingTrip(null);
    setForm({ name: '', destination: '', startDate: '', endDate: '', notes: '', autoGenDays: true });
    setShowModal(true);
  };

  const openEdit = (e: React.MouseEvent, trip: TripData) => {
    e.stopPropagation();
    setEditingTrip(trip);
    setForm({
      name: trip.name,
      destination: trip.destination || '',
      startDate: trip.startDate,
      endDate: trip.endDate,
      notes: trip.notes || '',
      autoGenDays: false,
    });
    setShowModal(true);
  };

  const handleDelete = async (e: React.MouseEvent, tripId: string) => {
    e.stopPropagation();
    if (!confirm(tr('Eliminare questo viaggio?'))) return;
    try {
      await (apiService as any).deleteTrip(tripId);
      setTrips(prev => prev.filter(t => t.id !== tripId));
    } catch (e) {
      console.error('Delete failed:', e);
    }
  };

  const handleSave = async () => {
    if (!form.name || !form.startDate || !form.endDate) return;
    try {
      let days = editingTrip?.days || [];
      if (!editingTrip && form.autoGenDays && form.startDate && form.endDate) {
        days = generateDays(form.startDate, form.endDate);
      }
      if (editingTrip) {
        const res = await (apiService as any).updateTrip(editingTrip.id, {
          name: form.name,
          destination: form.destination,
          startDate: form.startDate,
          endDate: form.endDate,
          notes: form.notes,
        });
        if (res.success) setTrips(prev => prev.map(t => t.id === editingTrip.id ? res.data : t));
      } else {
        const res = await (apiService as any).createTrip({
          name: form.name,
          destination: form.destination,
          startDate: form.startDate,
          endDate: form.endDate,
          notes: form.notes,
          days,
        });
        if (res.success) setTrips(prev => [res.data, ...prev]);
      }
      setShowModal(false);
    } catch (e) {
      console.error('Save trip failed:', e);
    }
  };

  // Partition trips into upcoming/ongoing vs. past (end date already elapsed).
  // endDate is a 'YYYY-MM-DD' string, so direct string comparison is safe.
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const upcomingTrips = trips
    .filter(t => t.endDate >= todayStr)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const pastTrips = trips
    .filter(t => t.endDate < todayStr)
    .sort((a, b) => b.endDate.localeCompare(a.endDate));

  const renderTripCard = (trip: TripData, past = false) => {
    const stats = countStats(trip);
    return (
      <div
        key={trip.id}
        className={`lc-row trip-row${past ? ' trip-row-past' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => navigate(`/trips/${trip.id}`)}
        onKeyDown={e => { if (e.key === 'Enter') navigate(`/trips/${trip.id}`); }}
      >
        <div className="lc-row-main">
          <div className="lc-row-top">
            <span className="lc-row-code">{formatDateRange(trip.startDate, trip.endDate)}</span>
            {past && <span className="pd-status"><i />{tr('Passato')}</span>}
          </div>
          <div className="lc-row-title">{trip.name}</div>
          {trip.destination && <div className="trip-row-dest">{trip.destination}</div>}
          {isAdmin && trip.user && (
            <div className="lc-row-sub">{trip.user.name}</div>
          )}
        </div>
        <dl className="lc-facts trip-row-facts">
          <div><dt>{tr('giorni')}</dt><dd>{trip.days.length}</dd></div>
          <div><dt>{tr('voli')}</dt><dd>{stats.flights}</dd></div>
          <div><dt>{tr('hotel')}</dt><dd>{stats.hotels}</dd></div>
          <div><dt>{tr('appunt.')}</dt><dd>{stats.apts}</dd></div>
        </dl>
        <div className="lc-row-side">
          <div className="lc-row-actions">
            <button className="pd-btn pd-btn-sm" onClick={e => openEdit(e, trip)} title={tr('Modifica')}>{tr('Modifica')}</button>
            <button className="pd-btn pd-btn-sm trip-btn-del" onClick={e => handleDelete(e, trip.id)} title={tr('Elimina')}>{tr('Elimina')}</button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="trips-page lc-page">
      <div className="pd-hero lc-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{t('menu.trips')}</span>
            {pastTrips.length > 0 && (
              <span className="pd-chip">{tr(pastTrips.length === 1 ? '{n} passato' : '{n} passati', { n: pastTrips.length })}</span>
            )}
          </div>
          <h1 className="pd-title">{t('menu.trips')}</h1>
          <p className="pd-subtitle">
            {tr(upcomingTrips.length === 1 ? '{n} viaggio in programma' : '{n} viaggi in programma', { n: upcomingTrips.length })}
          </p>
        </div>
        <div className="lc-hero-actions">
          <button className="pd-btn pd-btn-primary" onClick={openNew}>
            {tr('+ Nuovo Viaggio')}
          </button>
        </div>
      </div>

      {loading ? (
        <div className="lc-empty">{tr('Caricamento...')}</div>
      ) : trips.length === 0 ? (
        <div className="lc-empty">
          <strong>{tr('Nessun viaggio')}</strong>
          <p style={{ margin: '0 0 1rem' }}>{tr('Crea il tuo primo viaggio per iniziare')}</p>
          <button className="pd-btn pd-btn-primary" onClick={openNew}>{tr('+ Nuovo Viaggio')}</button>
        </div>
      ) : (
        <>
          {upcomingTrips.length > 0 ? (
            <div className="lc-rows">
              {upcomingTrips.map(trip => renderTripCard(trip))}
            </div>
          ) : (
            <div className="lc-empty">{tr('Nessun viaggio in programma')}</div>
          )}

          {pastTrips.length > 0 && (
            <div className="trips-past-section">
              <button
                className="trips-past-toggle"
                onClick={() => setShowPast(s => !s)}
                aria-expanded={showPast}
              >
                <span className={`trips-past-chevron ${showPast ? 'open' : ''}`}>▶</span>
                {tr('Viaggi passati ({n})', { n: pastTrips.length })}
              </button>
              {showPast && (
                <div className="lc-rows trips-grid-past">
                  {pastTrips.map(trip => renderTripCard(trip, true))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* New / Edit Trip Modal */}
      {showModal && (
        <div className="modal-overlay" onClick={() => setShowModal(false)}>
          <div className="modal-box trips-modal" onClick={e => e.stopPropagation()}>
            <h2 className="modal-title">{editingTrip ? tr('Modifica Viaggio') : tr('Nuovo Viaggio')}</h2>
            <div className="form-group">
              <label>{tr('Nome viaggio *')}</label>
              <input
                type="text"
                value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder={tr('es. Viaggio Oriente 2026')}
                autoFocus
              />
            </div>
            <div className="form-group">
              <label>{tr('Destinazione')}</label>
              <input
                type="text"
                value={form.destination}
                onChange={e => setForm(f => ({ ...f, destination: e.target.value }))}
                placeholder={tr('es. Corea, Taiwan, HK, Singapore')}
              />
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>{tr('Data inizio *')}</label>
                <input type="date" value={form.startDate} onChange={e => setForm(f => ({ ...f, startDate: e.target.value }))} />
              </div>
              <div className="form-group">
                <label>{tr('Data fine *')}</label>
                <input type="date" value={form.endDate} onChange={e => setForm(f => ({ ...f, endDate: e.target.value }))} />
              </div>
            </div>
            {!editingTrip && (
              <label className="form-checkbox">
                <input type="checkbox" checked={form.autoGenDays} onChange={e => setForm(f => ({ ...f, autoGenDays: e.target.checked }))} />
                {tr('Genera automaticamente tutti i giorni')}
              </label>
            )}
            <div className="form-group">
              <label>{tr('Note')}</label>
              <textarea rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder={tr('Note...')} />
            </div>
            <div className="modal-actions">
              <button className="pd-btn" onClick={() => setShowModal(false)}>{tr('Annulla')}</button>
              <button className="pd-btn pd-btn-primary" onClick={handleSave}>
                {editingTrip ? tr('Salva') : tr('Crea Viaggio')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
