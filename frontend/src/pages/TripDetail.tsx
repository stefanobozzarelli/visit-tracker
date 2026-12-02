import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { TripPdfUpload } from '../components/TripPdfUpload';
import { exportTripPdf } from '../utils/exportTripPdf';
import { exportTripExcel } from '../utils/exportTripExcel';
import { TripMeetingsPanel } from '../components/TripMeetingsPanel';
import '../styles/ProjectDetail.css';
import '../styles/TripDetail.css';
import { tr } from '../i18n';

// ---- Types ----
interface TripHotel {
  id: string;
  name: string;
  checkIn: string;
  checkOut: string;
  status: 'programmato' | 'richiesto' | 'confermato' | 'cancellato';
}

interface Flight {
  id: string;
  route: string;
  details: string;
  status: 'programmato' | 'confermato' | 'cancellato';
  type: 'volo' | 'treno' | 'traghetto';
  departureTime?: string;
  arrivalTime?: string;
  endDate?: string;
}

type AptPeriod = 'mattina' | 'pranzo' | 'pomeriggio' | 'sera';

interface Appointment {
  id: string;
  time: string;
  endTime: string;
  client: string;
  status: string;
  notes: string;
  allDay?: boolean;
  endDate?: string;
  period?: AptPeriod;
  aptType?: 'cliente' | 'impegno';
}

interface TravelDay {
  id: string;
  date: string;
  dayOfWeek: string;
  location: string;
  notes: string;
  flights: Flight[];
  appointments: Appointment[];
}

interface Trip {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  destination?: string;
  notes?: string;
  participants?: string | null;
  days: TravelDay[];
  hotels: TripHotel[];
}

// ---- Constants ----
const FLIGHT_STATUSES = ['programmato', 'confermato', 'cancellato'];
const HOTEL_STATUSES = ['programmato', 'richiesto', 'confermato', 'cancellato'];
const APT_STATUSES = ['programmato', 'confermato', 'in_attesa', 'sollecitato', 'da_modificare', 'rifiutato', 'fatto_report'];
const TRANSPORT_ICONS: Record<string, string> = { volo: '✈', treno: '🚆', traghetto: '⛴' };

const STATUS_LABELS: Record<string, string> = {
  programmato: 'Programmato',
  richiesto: 'Richiesto',
  confermato: 'Confermato',
  in_attesa: 'In attesa',
  sollecitato: 'Sollecitato',
  da_modificare: 'Da modificare',
  rifiutato: 'Rifiutato',
  fatto_report: 'Fatto / Report',
  cancellato: 'Cancellato',
};

const DAY_NAMES_IT = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
const LOCALE = 'it-IT';

function uid(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}
function formatTime(val: string): string {
  const d = val.replace(/\D/g, '');
  return d.length === 4 ? `${d.slice(0, 2)}:${d.slice(2)}` : val;
}
function fmtShort(dateStr: string) {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' });
}
function fmtMed(dateStr: string) {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString(LOCALE, { day: '2-digit', month: 'short' });
}
function checkOutDisplay(dateStr: string) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString(LOCALE, { day: '2-digit', month: 'short' });
}
function extractTime(details: string): string {
  if (!details) return '00:00';
  const m = details.match(/\b(\d{1,2}:\d{2})\b/);
  if (!m) return '00:00';
  return m[1].length === 4 ? `0${m[1]}` : m[1];
}
function flightSortTime(f: Flight): string {
  if (f.departureTime) return f.departureTime;
  const extracted = extractTime(f.details);
  return extracted;
}

const PERIOD_SORT: Record<AptPeriod, string> = { mattina: '07:00', pranzo: '12:00', pomeriggio: '14:30', sera: '20:00' };
const PERIOD_LABELS: Record<AptPeriod, string> = { mattina: 'Mattina', pranzo: 'Pranzo', pomeriggio: 'Pomeriggio', sera: 'Sera' };

function aptSortKey(a: Appointment): string {
  if (a.allDay) return '00:00';
  if (a.time) return a.time;
  if (a.period) return PERIOD_SORT[a.period] || '00:00';
  return '00:00';
}

function fmtAptTime(a: Appointment): string {
  if (a.allDay) return tr('Giornata intera');
  if (a.time) return a.time + (a.endTime ? `–${a.endTime}` : '');
  if (a.period) return tr(PERIOD_LABELS[a.period]);
  return '—';
}

// ---- Status Dropdown ----
interface StatusDropdownProps {
  status: string;
  statuses: string[];
  onChange: (s: string) => void;
  type?: 'flight' | 'hotel' | 'apt';
}
function StatusDropdown({ status, statuses, onChange, type = 'apt' }: StatusDropdownProps) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 0 });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    if (open) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && ref.current) {
      const r = ref.current.getBoundingClientRect();
      setMenuPos({ top: r.bottom + 3, left: r.left, width: r.width });
    }
    setOpen(v => !v);
  };

  const badgeCls = type === 'flight'
    ? (status === 'confermato' ? 'status-badge confermato' : status === 'cancellato' ? 'status-badge cancellato' : 'status-badge programmato')
    : type === 'hotel'
    ? (status === 'confermato' ? 'status-badge confermato' : status === 'cancellato' ? 'status-badge cancellato' : 'status-badge hotel-programmato')
    : `status-badge ${status}`;

  return (
    <div className="status-dropdown-wrap" ref={ref}>
      <button className={badgeCls} onClick={handleToggle}>
        {STATUS_LABELS[status] ? tr(STATUS_LABELS[status]) : status}
      </button>
      {open && (
        <div className="status-dropdown-menu" style={{ top: menuPos.top, left: menuPos.left, minWidth: menuPos.width }}>
          {statuses.map(s => (
            <button
              key={s}
              className={`status-dropdown-item${s === status ? ' active' : ''}`}
              onClick={() => { onChange(s); setOpen(false); }}
            >
              {tr(STATUS_LABELS[s])}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- Main Component ----
export const TripDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [trip, setTrip] = useState<Trip | null>(null);
  // Mappa "clientName|YYYY-MM-DD" → delivery status aggregato della visita corrispondente.
  // Usata per mostrare lo stato di consegna nel badge dell'appuntamento (riga "Hafary", "Hirata"...).
  const [visitDeliveryMap, setVisitDeliveryMap] = useState<Map<string, 'ready' | 'partial' | 'fully' | null>>(new Map());
  const [loading, setLoading] = useState(true);
  // Save status for the trip auto-save (see saveTrip/flushSave below)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const pendingTripRef = useRef<Trip | null>(null);
  const savingInFlightRef = useRef(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'list' | 'report' | 'meetings'>('list');
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());
  const [allExpanded, setAllExpanded] = useState(false);
  const [highlightDayId, setHighlightDayId] = useState<string | null>(null);
  const todayStr = new Date().toISOString().slice(0, 10);
  const didInitialScrollRef = useRef(false);
  const pendingScrollDayIdRef = useRef<string | null>(null);

  // PDF upload & export
  const [showPdfUpload, setShowPdfUpload] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const [showExportModal, setShowExportModal] = useState<'pdf' | 'excel' | null>(null);
  const [exportFrom, setExportFrom] = useState('');
  const [exportTo, setExportTo] = useState('');

  // Modals
  const [showEditTripModal, setShowEditTripModal] = useState(false);
  const [showDayModal, setShowDayModal] = useState(false);
  const [editingDay, setEditingDay] = useState<TravelDay | null>(null);
  const [showAptModal, setShowAptModal] = useState(false);
  const [aptContext, setAptContext] = useState<{ dayId: string; apt?: Appointment } | null>(null);

  // Inline flight form
  const [showFlightForm, setShowFlightForm] = useState<string | null>(null); // dayId
  const [flightForm, setFlightForm] = useState({ route: '', details: '', status: 'programmato', type: 'volo', departureTime: '', arrivalTime: '', flightDate: '', flightEndDate: '' });
  const [editingFlight, setEditingFlight] = useState<{ dayId: string; flight: Flight } | null>(null);

  // Inline hotel form
  const [showHotelForm, setShowHotelForm] = useState<string | null>(null); // dayId (to pre-fill checkIn)
  const [hotelForm, setHotelForm] = useState({ name: '', checkIn: '', checkOut: '', status: 'programmato' });
  const [editingHotel, setEditingHotel] = useState<TripHotel | null>(null);

  // Forms
  const [tripForm, setTripForm] = useState({ name: '', destination: '', startDate: '', endDate: '', notes: '', participants: '' });
  const [dayForm, setDayForm] = useState({ date: '', dateTo: '', location: '', notes: '' });
  const [dayMultiMode, setDayMultiMode] = useState(false);
  const [aptForm, setAptForm] = useState({ time: '', endTime: '', client: '', status: 'programmato', notes: '', allDay: false, endDate: '', targetDayId: '', period: '' as string, aptType: 'cliente' as string, timingMode: 'orario' as string });

  // Client autocomplete
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [clientSuggestions, setClientSuggestions] = useState<{ id: string; name: string }[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  useEffect(() => {
    apiService.getClients().then((res: any) => {
      if (res.success && res.data) setClients(res.data.map((c: any) => ({ id: c.id, name: c.name })));
    }).catch(() => {});
  }, []);

  // Close export menu on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node))
        setShowExportMenu(false);
    };
    if (showExportMenu) document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showExportMenu]);

  const scrollToDay = useCallback((dayId: string) => {
    requestAnimationFrame(() => {
      const el = document.getElementById(`trip-day-${dayId}`);
      if (!el) return;
      const headerBar = document.querySelector('.td-header-bar') as HTMLElement;
      const offset = headerBar ? headerBar.offsetHeight + 12 : 80;
      const scroller = document.querySelector('.app-layout-content') as HTMLElement ?? document.documentElement;
      const top = scroller.scrollTop + el.getBoundingClientRect().top - offset;
      scroller.scrollTo({ top, behavior: 'instant' as ScrollBehavior });
    });
  }, []);

  // Execute pending scroll AFTER expandedDays change is committed to DOM (Comprimi/Espandi)
  useEffect(() => {
    if (!pendingScrollDayIdRef.current) return;
    const dayId = pendingScrollDayIdRef.current;
    pendingScrollDayIdRef.current = null;
    scrollToDay(dayId);
  }, [expandedDays]); // eslint-disable-line react-hooks/exhaustive-deps

  // Initial scroll to today: fires once per list-tab visit, skipped on saves
  useEffect(() => {
    if (activeTab !== 'list') {
      didInitialScrollRef.current = false;
      return;
    }
    if (!trip || didInitialScrollRef.current) return;
    const todayDay = trip.days.find(d => d.date === todayStr);
    if (todayDay) {
      scrollToDay(todayDay.id);
      didInitialScrollRef.current = true;
    }
  }, [activeTab, trip]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadTrip = async () => {
    try {
      const res = await (apiService as any).getTrip(id);
      if (res.success) {
        setTrip({ ...res.data, hotels: res.data.hotels || [] });
        // Auto-expand today if present
        const today = res.data.days.find((d: TravelDay) => d.date === todayStr);
        if (today) {
          setExpandedDays(new Set([today.id]));
        }
        // Carica le visite del periodo per popolare la mappa delivery
        loadVisitsDeliveryStatus(res.data);
      }
    } catch (e) {
      console.error('Failed to load trip:', e);
    } finally {
      setLoading(false);
    }
  };

  /** Costruisce la mappa "clientName|YYYY-MM-DD" → delivery status guardando
   *  le visite del periodo del viaggio. */
  const loadVisitsDeliveryStatus = async (tripData: Trip) => {
    try {
      const startDate = tripData.startDate;
      const endDate = tripData.endDate;
      const visitsRes = await apiService.getVisits({ startDate, endDate } as any);
      if (!visitsRes.success || !visitsRes.data) return;

      const map = new Map<string, 'ready' | 'partial' | 'fully' | null>();
      for (const v of visitsRes.data as any[]) {
        const clientName = (v.client?.name || '').trim().toLowerCase();
        if (!clientName || !v.visit_date) continue;
        // visit_date può arrivare come "2026-05-18T00:00:00.000Z" → estrai YYYY-MM-DD
        const dateStr = String(v.visit_date).slice(0, 10);
        const key = `${clientName}|${dateStr}`;
        const sectionReports = (v.reports || []).filter((r: any) => r.section !== '__metadata__');
        if (sectionReports.length === 0) {
          map.set(key, null);
        } else {
          const delivered = sectionReports.filter((r: any) => r.delivered_at).length;
          if (delivered === 0) map.set(key, 'ready');
          else if (delivered === sectionReports.length) map.set(key, 'fully');
          else map.set(key, 'partial');
        }
      }
      setVisitDeliveryMap(map);
    } catch (e) {
      console.error('Failed to load visits delivery status:', e);
    }
  };

  useEffect(() => { if (id) loadTrip(); }, [id]);

  // Serialized auto-save: always sends the LATEST trip state, retries on
  // failure, and surfaces the outcome via saveStatus. This prevents two
  // problems with the old fire-and-forget save: (1) silent data loss when a
  // request failed (the user was never told), and (2) a fast second edit
  // overwriting the first with a stale snapshot.
  const flushSave = useCallback(async () => {
    if (savingInFlightRef.current) return; // a flush loop is already running
    savingInFlightRef.current = true;
    try {
      while (pendingTripRef.current) {
        const toSave = pendingTripRef.current;
        pendingTripRef.current = null; // claim the latest state
        setSaveStatus('saving');
        let ok = false;
        for (let attempt = 0; attempt < 3 && !ok; attempt++) {
          try {
            await (apiService as any).updateTrip(toSave.id, { days: toSave.days, hotels: toSave.hotels || [] });
            ok = true;
          } catch (e) {
            console.error(`Save trip failed (tentativo ${attempt + 1}/3):`, e);
            if (attempt < 2) await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
          }
        }
        if (!ok) {
          // Keep the unsaved snapshot so the next edit (or a manual retry)
          // resends it instead of losing it.
          if (!pendingTripRef.current) pendingTripRef.current = toSave;
          setSaveStatus('error');
          return;
        }
      }
      setSaveStatus('saved');
    } finally {
      savingInFlightRef.current = false;
    }
  }, []);

  const saveTrip = useCallback((updated: Trip) => {
    setTrip(updated);
    pendingTripRef.current = updated;
    flushSave();
  }, [flushSave]);

  // Warn before leaving the page if there are still unsaved changes.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (pendingTripRef.current || savingInFlightRef.current || saveStatus === 'error') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [saveStatus]);

  const toggleDay = (dayId: string) => {
    setExpandedDays(prev => {
      const next = new Set(prev);
      next.has(dayId) ? next.delete(dayId) : next.add(dayId);
      return next;
    });
  };

  const goToDay = (dayId: string) => {
    setActiveTab('list');
    setExpandedDays(prev => new Set([...prev, dayId]));
    setHighlightDayId(dayId);
    setTimeout(() => {
      const el = document.getElementById(`trip-day-${dayId}`);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 150);
    setTimeout(() => setHighlightDayId(null), 3000);
  };

  // ---- Day ops ----
  const updateDayField = (dayId: string, field: string, value: string) => {
    if (!trip) return;
    saveTrip({ ...trip, days: trip.days.map(d => d.id === dayId ? { ...d, [field]: value } : d) });
  };
  const deleteDay = (dayId: string) => {
    if (!trip || !confirm(tr('Eliminare questo giorno?'))) return;
    saveTrip({ ...trip, days: trip.days.filter(d => d.id !== dayId) });
  };
  const saveDay = () => {
    if (!trip || !dayForm.date) return;
    if (editingDay) {
      saveTrip({ ...trip, days: trip.days.map(day => day.id === editingDay.id ? { ...day, date: dayForm.date, location: dayForm.location, notes: dayForm.notes } : day) });
    } else if (dayMultiMode && dayForm.dateTo && dayForm.dateTo >= dayForm.date) {
      const newDays: TravelDay[] = [];
      const addedIds: string[] = [];
      const cur = new Date(dayForm.date + 'T00:00:00');
      const end = new Date(dayForm.dateTo + 'T00:00:00');
      while (cur <= end) {
        const dateStr = cur.toISOString().slice(0, 10);
        if (!trip.days.find(d => d.date === dateStr)) {
          const dObj = new Date(dateStr + 'T00:00:00');
          const newDay: TravelDay = { id: `d${uid()}`, date: dateStr, dayOfWeek: DAY_NAMES_IT[dObj.getDay()], location: dayForm.location, notes: dayForm.notes, flights: [], appointments: [] };
          newDays.push(newDay);
          addedIds.push(newDay.id);
        }
        cur.setDate(cur.getDate() + 1);
      }
      if (newDays.length > 0) {
        setExpandedDays(prev => new Set([...prev, ...addedIds]));
        saveTrip({ ...trip, days: [...trip.days, ...newDays] });
      }
    } else {
      const d = new Date(dayForm.date + 'T00:00:00');
      const newDay: TravelDay = { id: `d${uid()}`, date: dayForm.date, dayOfWeek: DAY_NAMES_IT[d.getDay()], location: dayForm.location, notes: dayForm.notes, flights: [], appointments: [] };
      setExpandedDays(prev => new Set([...prev, newDay.id]));
      saveTrip({ ...trip, days: [...trip.days, newDay] });
    }
    setShowDayModal(false);
    setDayMultiMode(false);
  };

  // ---- Flight ops ----
  const saveFlight = (dayId: string) => {
    if (!trip || !flightForm.route.trim()) return;
    const { flightDate, flightEndDate, ...flightData } = flightForm;
    const flightPayload = { ...flightData, ...(flightEndDate ? { endDate: flightEndDate } : { endDate: undefined }) };
    let days;
    if (editingFlight && editingFlight.dayId === dayId) {
      const targetDate = flightDate || trip.days.find(d => d.id === dayId)?.date || '';
      const currentDate = trip.days.find(d => d.id === dayId)?.date || '';
      const targetDay = trip.days.find(d => d.date === targetDate);
      if (targetDate && targetDate !== currentDate && targetDay) {
        days = trip.days.map(d => {
          if (d.id === dayId) return { ...d, flights: d.flights.filter(f => f.id !== editingFlight.flight.id) };
          if (d.id === targetDay.id) return { ...d, flights: [...d.flights, { ...editingFlight.flight, ...flightPayload }] };
          return d;
        });
      } else {
        days = trip.days.map(d => {
          if (d.id !== dayId) return d;
          return { ...d, flights: d.flights.map(f => f.id === editingFlight.flight.id ? { ...f, ...flightPayload } : f) };
        });
      }
      setEditingFlight(null);
    } else {
      days = trip.days.map(d => {
        if (d.id !== dayId) return d;
        return { ...d, flights: [...d.flights, { id: `f${uid()}`, ...flightPayload } as Flight] };
      });
    }
    saveTrip({ ...trip, days });
    setFlightForm({ route: '', details: '', status: 'programmato', type: 'volo', departureTime: '', arrivalTime: '', flightDate: '', flightEndDate: '' });
    setShowFlightForm(null);
  };
  const deleteFlight = (dayId: string, flightId: string) => {
    if (!trip) return;
    saveTrip({ ...trip, days: trip.days.map(d => d.id === dayId ? { ...d, flights: d.flights.filter(f => f.id !== flightId) } : d) });
  };
  const updateFlightStatus = (dayId: string, flightId: string, status: string) => {
    if (!trip) return;
    saveTrip({ ...trip, days: trip.days.map(d => d.id !== dayId ? d : { ...d, flights: d.flights.map(f => f.id === flightId ? { ...f, status: status as Flight['status'] } : f) }) });
  };

  // ---- Hotel ops ----
  const getHotelsForDay = (date: string): TripHotel[] => {
    if (!trip) return [];
    return (trip.hotels || []).filter(h => h.checkIn <= date && h.checkOut >= date);
  };

  const saveHotel = () => {
    if (!trip || !hotelForm.name.trim() || !hotelForm.checkIn || !hotelForm.checkOut) return;
    let hotels: TripHotel[];
    if (editingHotel) {
      hotels = trip.hotels.map(h => h.id === editingHotel.id ? ({ ...h, ...hotelForm } as TripHotel) : h);
    } else {
      hotels = [...(trip.hotels || []), { id: `h${uid()}`, ...hotelForm } as TripHotel];
    }
    saveTrip({ ...trip, hotels });
    setHotelForm({ name: '', checkIn: '', checkOut: '', status: 'programmato' });
    setShowHotelForm(null);
    setEditingHotel(null);
  };

  const deleteHotel = (hotelId: string) => {
    if (!trip) return;
    saveTrip({ ...trip, hotels: trip.hotels.filter(h => h.id !== hotelId) });
  };

  const updateHotelStatus = (hotelId: string, status: string) => {
    if (!trip) return;
    saveTrip({ ...trip, hotels: trip.hotels.map(h => h.id === hotelId ? { ...h, status: status as TripHotel['status'] } : h) });
  };

  // ---- Appointment ops ----
  const saveApt = () => {
    if (!trip || !aptContext) return;
    const isPeriodMode = aptForm.timingMode !== 'orario' && aptForm.timingMode !== 'allday';
    // Typed loosely: form fields are plain strings, Appointment uses unions
    const aptData: any = {
      ...aptForm,
      time: (aptForm.timingMode === 'allday' || isPeriodMode) ? '' : aptForm.time,
      endTime: (aptForm.timingMode === 'allday' || isPeriodMode) ? '' : aptForm.endTime,
      allDay: aptForm.timingMode === 'allday',
      period: isPeriodMode ? aptForm.timingMode as AptPeriod : undefined,
    };
    const baseDay = trip.days.find(d => d.id === aptContext.dayId);
    const isMultiDay = !aptContext.apt && aptForm.endDate && baseDay && aptForm.endDate > baseDay.date;

    if (isMultiDay && baseDay) {
      let updatedDays = [...trip.days];
      const cur = new Date(baseDay.date + 'T00:00:00');
      const end = new Date(aptForm.endDate + 'T00:00:00');
      while (cur <= end) {
        const dateStr = cur.toISOString().slice(0, 10);
        const idx = updatedDays.findIndex(d => d.date === dateStr);
        if (idx >= 0) {
          updatedDays[idx] = { ...updatedDays[idx], appointments: [...updatedDays[idx].appointments, { id: `a${uid()}`, ...aptData, endDate: undefined }] };
        } else {
          const dObj = new Date(dateStr + 'T00:00:00');
          updatedDays.push({ id: `d${uid()}`, date: dateStr, dayOfWeek: DAY_NAMES_IT[dObj.getDay()], location: baseDay.location, notes: '', flights: [], appointments: [{ id: `a${uid()}`, ...aptData, endDate: undefined }] });
        }
        cur.setDate(cur.getDate() + 1);
      }
      saveTrip({ ...trip, days: updatedDays });
    } else {
      const movingToDay = aptContext.apt && aptForm.targetDayId && aptForm.targetDayId !== aptContext.dayId;
      const days = trip.days.map(d => {
        if (aptContext.apt) {
          if (!movingToDay) {
            // same day: update in place
            if (d.id !== aptContext.dayId) return d;
            return { ...d, appointments: d.appointments.map(a => a.id === aptContext.apt!.id ? { ...a, ...aptData } : a) };
          }
          // moving to a different day
          if (d.id === aptContext.dayId)
            return { ...d, appointments: d.appointments.filter(a => a.id !== aptContext.apt!.id) };
          if (d.id === aptForm.targetDayId)
            return { ...d, appointments: [...d.appointments, { ...aptContext.apt!, ...aptData }] };
          return d;
        }
        // new appointment
        if (d.id !== aptContext.dayId) return d;
        return { ...d, appointments: [...d.appointments, { id: `a${uid()}`, ...aptData }] };
      });
      saveTrip({ ...trip, days });
    }
    setShowAptModal(false);
  };
  const deleteApt = (dayId: string, aptId: string) => {
    if (!trip) return;
    saveTrip({ ...trip, days: trip.days.map(d => d.id === dayId ? { ...d, appointments: d.appointments.filter(a => a.id !== aptId) } : d) });
  };
  const updateAptStatus = (dayId: string, aptId: string, status: string) => {
    if (!trip) return;
    saveTrip({ ...trip, days: trip.days.map(d => d.id !== dayId ? d : { ...d, appointments: d.appointments.map(a => a.id === aptId ? { ...a, status } : a) }) });
  };

  // ---- Trip meta ----
  const saveTripMeta = async () => {
    if (!trip) return;
    setTrip({ ...trip, ...tripForm });
    try {
      await (apiService as any).updateTrip(trip.id, {
        name: tripForm.name, destination: tripForm.destination,
        startDate: tripForm.startDate, endDate: tripForm.endDate, notes: tripForm.notes,
        participants: tripForm.participants,
      });
    } catch (e) { console.error(e); }
    setShowEditTripModal(false);
  };
  const deleteTrip = async () => {
    if (!trip || !confirm(tr('Eliminare questo viaggio?'))) return;
    try { await (apiService as any).deleteTrip(trip.id); navigate('/trips'); } catch (e) { console.error(e); }
  };

  if (loading) return <div className="td-loading">{tr('Caricamento...')}</div>;
  if (!trip) return <div className="td-loading">{tr('Viaggio non trovato')}</div>;

  const sortedDays = [...trip.days].sort((a, b) => a.date.localeCompare(b.date));
  const totalFlights = trip.days.reduce((s, d) => s + d.flights.length, 0);
  const totalApts = trip.days.reduce((s, d) => s + d.appointments.length, 0);
  const hotelNames = [...new Set((trip.hotels || []).map(h => h.name).filter(Boolean))];
  const locations = [...new Set(trip.days.map(d => d.location).filter(Boolean))];

  const statusCounts = trip.days.flatMap(d => d.appointments).reduce((acc, a) => {
    acc[a.status] = (acc[a.status] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  return (
    <div className="pd-page trip-pd">
      <button className="pd-back" onClick={() => navigate('/trips')}>← {tr('Viaggi')}</button>

      {/* ===== HEADER ===== */}
      <header className="pd-hero trip-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('{n} giorni', { n: trip.days.length })}</span>
            {trip.destination && <span className="pd-chip pd-chip-soft">📍 {trip.destination}</span>}
            {saveStatus === 'saving' && <span className="td-save-status saving">{tr('Salvataggio…')}</span>}
            {saveStatus === 'saved' && <span className="td-save-status saved">{tr('Salvato')} ✓</span>}
            {saveStatus === 'error' && (
              <button className="td-save-status error" onClick={() => flushSave()} title={tr('Riprova a salvare')}>
                ⚠ {tr('Salvataggio non riuscito — Riprova')}
              </button>
            )}
          </div>
          <h1 className="pd-title">{trip.name}</h1>
          <p className="pd-subtitle">
            {new Date(trip.startDate + 'T00:00:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })}
            {' — '}
            {new Date(trip.endDate + 'T00:00:00').toLocaleDateString(LOCALE, { day: 'numeric', month: 'long', year: 'numeric' })}
            {trip.participants ? ` · ${trip.participants}` : ''}
          </p>
        </div>
        <div className="trip-actions">
          <button className="pd-btn pd-btn-sm" onClick={() => setShowPdfUpload(true)}>↑ {tr('Carica file prenotazione')}</button>
          <div className="td-export-wrap" ref={exportMenuRef}>
            <button className="pd-btn pd-btn-sm" onClick={() => setShowExportMenu(v => !v)}>↓ {tr('Esporta')} ▾</button>
            {showExportMenu && (
              <div className="td-export-menu">
                <button onClick={() => {
                  setExportFrom(trip.startDate); setExportTo(trip.endDate);
                  setShowExportModal('pdf'); setShowExportMenu(false);
                }}>📄 {tr('Esporta PDF')}</button>
                <button onClick={() => {
                  setExportFrom(trip.startDate); setExportTo(trip.endDate);
                  setShowExportModal('excel'); setShowExportMenu(false);
                }}>📊 {tr('Esporta Excel')}</button>
              </div>
            )}
          </div>
          <button className="pd-btn pd-btn-primary pd-btn-sm" title={tr('Modifica')} onClick={() => {
            setTripForm({ name: trip.name, destination: trip.destination || '', startDate: trip.startDate, endDate: trip.endDate, notes: trip.notes || '', participants: trip.participants || '' });
            setShowEditTripModal(true);
          }}>{tr('Modifica')}</button>
          <button className="pd-btn pd-btn-sm trip-del" title={tr('Elimina')} onClick={deleteTrip}>🗑</button>
        </div>
      </header>

      {/* Key figures */}
      <div className="pd-kpis">
        <div className="pd-kpi" style={{ '--pd-accent': '#6F303A' } as React.CSSProperties}>
          <span>📍 {tr('Destinazioni')}</span>
          <strong>{locations.length}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': '#94CCCF' } as React.CSSProperties}>
          <span>✈ {tr('Voli')}</span>
          <strong>{totalFlights}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': '#937D64' } as React.CSSProperties}>
          <span>🏨 {tr('Hotel')}</span>
          <strong>{hotelNames.length}</strong>
        </div>
        <div className="pd-kpi" style={{ '--pd-accent': '#B0AF6A' } as React.CSSProperties}>
          <span>📅 {tr('Appuntamenti')}</span>
          <strong>{totalApts}</strong>
        </div>
      </div>

      {/* Tabs (sticky; class td-header-bar is used for scroll offsets) */}
      <div className="td-header-bar trip-tabbar">
        <div className="td-tabs">
          <button className={`td-tab${activeTab === 'overview' ? ' active' : ''}`} onClick={() => setActiveTab('overview')}>
            📊 {tr('Panoramica')}
          </button>
          <button className={`td-tab${activeTab === 'list' ? ' active' : ''}`} onClick={() => setActiveTab('list')}>
            ☰ {tr('Lista')}
          </button>
          <button className={`td-tab${activeTab === 'report' ? ' active' : ''}`} onClick={() => setActiveTab('report')}>
            📋 {tr('Report')}
          </button>
          <button className={`td-tab${activeTab === 'meetings' ? ' active' : ''}`} onClick={() => setActiveTab('meetings')}>
            🤝 {tr('Incontri')}
          </button>
        </div>
        {activeTab === 'list' && (
          <button
            className="trip-expand-btn"
            onClick={() => {
              if (!trip) return;
              if (allExpanded) {
                // Capture the topmost visible day before collapsing
                const headerBar = document.querySelector('.td-header-bar') as HTMLElement;
                const headerBottom = headerBar ? headerBar.getBoundingClientRect().bottom + 12 : 80;
                const dayEls = document.querySelectorAll('[id^="trip-day-"]');
                let topDayId: string | null = null;
                for (const el of Array.from(dayEls)) {
                  if (el.getBoundingClientRect().bottom > headerBottom) {
                    topDayId = el.id.replace('trip-day-', '');
                    break;
                  }
                }
                const todayDay = trip.days.find(d => d.date === todayStr);
                // Schedule scroll to that day AFTER collapse commits to DOM
                pendingScrollDayIdRef.current = topDayId ?? (todayDay ? todayDay.id : null);
                setExpandedDays(new Set(todayDay ? [todayDay.id] : []));
                setAllExpanded(false);
              } else {
                setExpandedDays(new Set(trip.days.map(d => d.id)));
                setAllExpanded(true);
              }
            }}
          >
            {allExpanded ? `▲ ${tr('Comprimi')}` : `▼ ${tr('Espandi tutti')}`}
          </button>
        )}
      </div>

      {/* ===== INCONTRI ===== */}
      {activeTab === 'meetings' && (
        <TripMeetingsPanel trip={trip} onEditParticipants={() => {
          setTripForm({ name: trip.name, destination: trip.destination || '', startDate: trip.startDate, endDate: trip.endDate, notes: trip.notes || '', participants: trip.participants || '' });
          setShowEditTripModal(true);
        }} />
      )}

      {/* ===== PANORAMICA ===== */}
      {activeTab === 'overview' && (
        <div className="td-overview">
          <div className="pd-grid">
            <section className="pd-card" style={{ '--pd-accent': '#6F303A' } as React.CSSProperties}>
              <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Panoramica')}</h3>
              <div className="pd-fields">
                <div className="pd-field">
                  <span className="pd-field-label">{tr('Destinazione')}</span>
                  <span className={`pd-field-value${trip.destination ? '' : ' empty'}`}>{trip.destination || '—'}</span>
                </div>
                <div className="pd-field">
                  <span className="pd-field-label">{tr('Partecipanti')}</span>
                  <span className={`pd-field-value${trip.participants ? '' : ' empty'}`}>{trip.participants || '—'}</span>
                </div>
                <div className="pd-field" style={{ gridColumn: '1 / -1' }}>
                  <span className="pd-field-label">{tr('Destinazioni')}</span>
                  <span className={`pd-field-value${locations.length ? '' : ' empty'}`}>{locations.join(' · ') || '—'}</span>
                </div>
              </div>
            </section>
            <section className="pd-card" style={{ '--pd-accent': '#B0AF6A' } as React.CSSProperties}>
              <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>▲</span>{tr('Stato Appuntamenti')}</h3>
              <div className="td-overview-list">
                {Object.entries(statusCounts).map(([s, count]) => (
                  <div key={s} className="td-overview-status-row">
                    <span>{STATUS_LABELS[s] ? tr(STATUS_LABELS[s]) : s}</span>
                    <strong>{count}</strong>
                  </div>
                ))}
                {totalApts === 0 && <p className="pd-empty">{tr('Nessun appuntamento')}</p>}
              </div>
            </section>
            <section className="pd-card" style={{ '--pd-accent': '#94CCCF' } as React.CSSProperties}>
              <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✈</span>{tr('Voli')}</h3>
              <div className="td-overview-list">
                {sortedDays.flatMap(d => d.flights.map(f => (
                  <div key={f.id} className="td-overview-item">
                    <span className="td-overview-date">{fmtMed(d.date)}</span>
                    <div>
                      <div className="td-overview-route">{f.route}{f.departureTime && <span className="td-overview-details"> {f.departureTime}{f.arrivalTime ? ` → ${f.arrivalTime}` : ''}</span>}</div>
                      <div className="td-overview-details">{f.details}</div>
                    </div>
                  </div>
                )))}
                {totalFlights === 0 && <p className="pd-empty">{tr('Nessun volo')}</p>}
              </div>
            </section>
            <section className="pd-card" style={{ '--pd-accent': '#937D64' } as React.CSSProperties}>
              <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>■</span>{tr('Hotel')}</h3>
              {hotelNames.length > 0 ? (
                <div className="td-hotels-wrap">
                  {hotelNames.map(h => <span key={h} className="td-hotel-chip">{h}</span>)}
                </div>
              ) : <p className="pd-empty">—</p>}
            </section>
            {trip.notes && (
              <section className="pd-card pd-card-wide" style={{ '--pd-accent': '#A46F37' } as React.CSSProperties}>
                <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>✎</span>{tr('Note')}</h3>
                <p className="pd-note">{trip.notes}</p>
              </section>
            )}
          </div>
        </div>
      )}

      {/* ===== LISTA ===== */}
      {activeTab === 'list' && (
        <div className="td-list">
          {sortedDays.map(day => {
            const isToday = day.date === todayStr;
            const isExpanded = expandedDays.has(day.id);
            const dateObj = new Date(day.date + 'T00:00:00');
            const dayNum = dateObj.getDate();
            const monthStr = dateObj.toLocaleDateString(LOCALE, { month: 'short' }).toUpperCase();
            const dateStr = dateObj.toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' });

            return (
              <div key={day.id} id={`trip-day-${day.id}`} className={`td-day-card${isToday ? ' today' : ''}${highlightDayId === day.id ? ' highlight' : ''}`}>
                {/* Header - click to expand */}
                <div className="td-day-header" onClick={() => toggleDay(day.id)}>
                  <div className={`td-date-box${isToday ? ' today' : ''}`}>
                    <span className="td-date-num">{dayNum}</span>
                    <span className="td-date-month">{monthStr}</span>
                  </div>
                  <div className="td-day-info">
                    <div className="td-day-location">
                      {day.location || '—'}
                      {isToday && <span className="td-today-badge">{tr('OGGI')}</span>}
                    </div>
                    <div className="td-day-summary">
                      <span>{dateStr}</span>
                      {day.flights.length > 0 && (
                        <span className="td-day-summary-item">
                          {TRANSPORT_ICONS[day.flights[0].type || 'volo']} {day.flights[0].route}
                          {day.flights.length > 1 && <span className="td-extra-badge">+{day.flights.length - 1}</span>}
                        </span>
                      )}
                      {getHotelsForDay(day.date).length > 0 && (
                        <span className="td-day-summary-item">🏨 {getHotelsForDay(day.date)[0].name}</span>
                      )}
                    </div>
                  </div>
                  <div className="td-day-header-right">
                    {day.appointments.length > 0 && (
                      <span className="td-apt-count-badge">🕐 {day.appointments.length}</span>
                    )}
                    <span className="td-chevron">{isExpanded ? '▲' : '▼'}</span>
                  </div>
                </div>

                {/* Expanded body */}
                {isExpanded && (
                  <div className="td-day-body">
                    {/* Hotels for this day */}
                    {getHotelsForDay(day.date).map(h => (
                      <div key={h.id} className="td-hotel-item">
                        <span className="td-hotel-icon">🏨</span>
                        <span className="td-hotel-name">{h.name}</span>
                        <span className="td-hotel-dates" style={{ fontSize: '0.75rem', color: '#A09A94' }}>
                          {fmtMed(h.checkIn)} → {checkOutDisplay(h.checkOut)}
                        </span>
                        <StatusDropdown status={h.status} statuses={HOTEL_STATUSES} onChange={s => updateHotelStatus(h.id, s)} type="hotel" />
                        <div className="td-item-actions">
                          <button className="td-icon-btn-sm" title={tr('Modifica')} onClick={e => { e.stopPropagation(); setEditingHotel(h); setHotelForm({ name: h.name, checkIn: h.checkIn, checkOut: h.checkOut, status: h.status }); setShowHotelForm(day.id); }}>
                            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168l10-10zM11.207 2.5 13.5 4.793 14.793 3.5 12.5 1.207zm1.586 3L10.5 3.207 4 9.707V10h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.293zm-9.761 5.175-.106.106-1.528 3.821 3.821-1.528.106-.106A.5.5 0 0 1 5 12.5V12h-.5a.5.5 0 0 1-.5-.5V11h-.5a.5.5 0 0 1-.468-.325z"/></svg>
                          </button>
                          <button className="td-icon-btn-sm danger" title={tr('Elimina hotel')} onClick={e => { e.stopPropagation(); deleteHotel(h.id); }}>
                            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0z"/><path d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4zM2.5 3h11V2h-11z"/></svg>
                          </button>
                        </div>
                      </div>
                    ))}

                    {/* Inline hotel form */}
                    {showHotelForm === day.id && (
                      <div className="td-flight-form">
                        <div className="td-flight-form-fields">
                          <input className="td-input" value={hotelForm.name} onChange={e => setHotelForm(f => ({ ...f, name: e.target.value }))} placeholder={tr('Nome hotel')} autoFocus />
                          <input className="td-input" type="date" value={hotelForm.checkIn} onChange={e => setHotelForm(f => ({ ...f, checkIn: e.target.value }))} />
                          <input className="td-input" type="date" value={hotelForm.checkOut} onChange={e => setHotelForm(f => ({ ...f, checkOut: e.target.value }))} />
                          <select className="td-select" value={hotelForm.status} onChange={e => setHotelForm(f => ({ ...f, status: e.target.value as TripHotel['status'] }))}>
                            <option value="programmato">{tr('Programmato')}</option>
                            <option value="richiesto">{tr('Richiesto')}</option>
                            <option value="confermato">{tr('Confermato')}</option>
                          </select>
                        </div>
                        <div className="td-flight-form-actions">
                          <button className="td-link-btn" onClick={() => { setShowHotelForm(null); setEditingHotel(null); setHotelForm({ name: '', checkIn: '', checkOut: '', status: 'programmato' }); }}>{tr('Annulla')}</button>
                          <button className="td-small-btn-primary" onClick={saveHotel}>{tr('Salva')}</button>
                        </div>
                      </div>
                    )}

                    {/* Inline transport form */}
                    {showFlightForm === day.id && (
                      <div className="td-flight-form">
                        <div className="td-flight-form-fields">
                          {editingFlight && (
                            <select className="td-select" value={flightForm.flightDate || day.date} onChange={e => setFlightForm(f => ({ ...f, flightDate: e.target.value }))}>
                              {sortedDays.map(sd => (
                                <option key={sd.date} value={sd.date}>
                                  {new Date(sd.date + 'T00:00:00').toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' })}{sd.location ? ` — ${sd.location}` : ''}
                                </option>
                              ))}
                            </select>
                          )}
                          <input className="td-input" value={flightForm.route} onChange={e => setFlightForm(f => ({ ...f, route: e.target.value }))} placeholder={tr('Tratta (es. BLQ-IST)')} autoFocus />
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <input className="td-input" type="time" value={flightForm.departureTime} onChange={e => setFlightForm(f => ({ ...f, departureTime: e.target.value }))} placeholder={tr('Partenza')} style={{ flex: 1 }} />
                            <span style={{ color: '#A09A94', fontSize: '0.85rem' }}>→</span>
                            <input className="td-input" type="time" value={flightForm.arrivalTime} onChange={e => setFlightForm(f => ({ ...f, arrivalTime: e.target.value }))} placeholder={tr('Arrivo')} style={{ flex: 1 }} />
                          </div>
                          <input className="td-input" value={flightForm.details} onChange={e => setFlightForm(f => ({ ...f, details: e.target.value }))} placeholder={tr('Dettagli (es. TK1322 10:55)')} />
                          <input className="td-input" type="date" value={flightForm.flightEndDate} min={flightForm.flightDate || day.date} onChange={e => setFlightForm(f => ({ ...f, flightEndDate: e.target.value }))} title={tr('Data fine (opzionale, es. traghetto notte)')} />
                          <select className="td-select" value={flightForm.type} onChange={e => setFlightForm(f => ({ ...f, type: e.target.value as Flight['type'] }))}>
                            <option value="volo">✈ {tr('Volo')}</option>
                            <option value="treno">🚆 {tr('Treno')}</option>
                            <option value="traghetto">⛴ {tr('Traghetto')}</option>
                          </select>
                          <select className="td-select" value={flightForm.status} onChange={e => setFlightForm(f => ({ ...f, status: e.target.value }))}>
                            <option value="programmato">{tr('Programmato')}</option>
                            <option value="confermato">{tr('Confermato')}</option>
                          </select>
                        </div>
                        <div className="td-flight-form-actions">
                          <button className="td-link-btn" onClick={() => { setShowFlightForm(null); setEditingFlight(null); setFlightForm({ route: '', details: '', status: 'programmato', type: 'volo', departureTime: '', arrivalTime: '', flightDate: '', flightEndDate: '' }); }}>{tr('Annulla')}</button>
                          <button className="td-small-btn-primary" onClick={() => saveFlight(day.id)}>{tr('Salva')}</button>
                        </div>
                      </div>
                    )}

                    {/* Trasporti + Appuntamenti unificati, ordinati per orario */}
                    {[
                      ...day.flights.map(f => ({ kind: 'flight' as const, sortTime: flightSortTime(f), f, a: null as Appointment | null })),
                      ...day.appointments.map(a => ({ kind: 'apt' as const, sortTime: aptSortKey(a), f: null as Flight | null, a })),
                    ].sort((x, y) => x.sortTime.localeCompare(y.sortTime)).map(item => item.f ? (
                      <div key={item.f.id} className="td-flight-item">
                        <span className="td-flight-icon">{TRANSPORT_ICONS[item.f.type || 'volo']}</span>
                        <div className="td-flight-info">
                          <span className="td-flight-route">{item.f.route}</span>
                          {item.f.departureTime && <span style={{ fontSize: '0.75rem', color: '#8E4A36', marginLeft: 5, fontVariantNumeric: 'tabular-nums' }}>{item.f.departureTime}{item.f.arrivalTime ? ` → ${item.f.arrivalTime}` : ''}</span>}
                          {item.f.endDate && <span style={{ fontSize: '0.7rem', color: '#8E4A36', marginLeft: 4 }}>→ {fmtMed(item.f.endDate)}</span>}
                          {item.f.details && <span className="td-flight-details">{item.f.details}</span>}
                        </div>
                        <StatusDropdown status={item.f.status} statuses={FLIGHT_STATUSES} onChange={s => updateFlightStatus(day.id, item.f!.id, s)} type="flight" />
                        <div className="td-item-actions">
                          <button className="td-icon-btn-sm" title={tr('Modifica')} onClick={e => { e.stopPropagation(); setFlightForm({ route: item.f!.route, details: item.f!.details, status: item.f!.status, type: item.f!.type || 'volo', departureTime: item.f!.departureTime || '', arrivalTime: item.f!.arrivalTime || '', flightDate: day.date, flightEndDate: item.f!.endDate || '' }); setEditingFlight({ dayId: day.id, flight: item.f! }); setShowFlightForm(day.id); }}>
                            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168l10-10zM11.207 2.5 13.5 4.793 14.793 3.5 12.5 1.207zm1.586 3L10.5 3.207 4 9.707V10h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.293zm-9.761 5.175-.106.106-1.528 3.821 3.821-1.528.106-.106A.5.5 0 0 1 5 12.5V12h-.5a.5.5 0 0 1-.5-.5V11h-.5a.5.5 0 0 1-.468-.325z"/></svg>
                          </button>
                          <button className="td-icon-btn-sm danger" title={tr('Elimina')} onClick={e => { e.stopPropagation(); deleteFlight(day.id, item.f!.id); }}>
                            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0z"/><path d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4zM2.5 3h11V2h-11z"/></svg>
                          </button>
                        </div>
                      </div>
                    ) : item.a ? (
                      <div key={item.a.id} className="td-apt-item">
                        <div className="td-apt-time">
                          <span style={{ fontSize: item.a.allDay || item.a.period ? '0.7rem' : undefined, opacity: item.a.allDay ? 0.7 : 1 }}>{fmtAptTime(item.a)}</span>
                        </div>
                        <div className="td-apt-main">
                          <div className="td-apt-client">{item.a.client}</div>
                          {item.a.notes && <div className="td-apt-notes">{item.a.notes}</div>}
                        </div>
                        {item.a.status === 'confermato' && item.a.aptType !== 'impegno' && (
                          <button
                            className="td-visit-link"
                            title={tr('Crea visita e segna come Fatto/Report')}
                            onClick={() => {
                              updateAptStatus(day.id, item.a!.id, 'fatto_report');
                              navigate(`/visits/new?client=${encodeURIComponent(item.a!.client)}&date=${day.date}&trip=${trip.id}&returnTo=${encodeURIComponent(`/trips/${trip.id}`)}`);
                            }}
                          >{tr('+ Visita')}</button>
                        )}
                        {item.a.status === 'fatto_report' && item.a.aptType !== 'impegno' && (() => {
                          // Cerca lo stato di consegna della visita corrispondente
                          // matching per "client|date" — fallback al badge generico se non trovata
                          const key = `${(item.a.client || '').trim().toLowerCase()}|${day.date}`;
                          const delivery = visitDeliveryMap.get(key);
                          if (delivery === 'fully') {
                            return <span className="td-visit-done" style={{ background: 'rgba(111, 48, 58, 0.12)', color: '#5A2630', borderColor: 'rgba(111, 48, 58, 0.3)' }} title={tr('Tutti i report consegnati al cliente')}>✓ {tr('Consegna completa')}</span>;
                          }
                          if (delivery === 'partial') {
                            return <span className="td-visit-done" style={{ background: 'rgba(212, 175, 55, 0.12)', color: '#87592a', borderColor: 'rgba(212, 175, 55, 0.3)' }} title={tr('Alcuni report consegnati, altri no')}>◐ {tr('Consegna parziale')}</span>;
                          }
                          if (delivery === 'ready') {
                            return <span className="td-visit-done" title={tr('Report pronti ma non ancora consegnati')}>✓ {tr('Report pronti')}</span>;
                          }
                          // Visita non trovata o senza report → badge generico legacy
                          return <span className="td-visit-done" title={tr('Visita registrata')}>✓ {tr('Report')}</span>;
                        })()}
                        <StatusDropdown status={item.a.status} statuses={APT_STATUSES} onChange={s => updateAptStatus(day.id, item.a!.id, s)} type="apt" />
                        <div className="td-item-actions">
                          <button className="td-icon-btn-sm" title={tr('Modifica')} onClick={e => { e.stopPropagation(); const a = item.a!; const tm = a.allDay ? 'allday' : a.period ? a.period : 'orario'; setAptContext({ dayId: day.id, apt: a }); setAptForm({ time: a.time, endTime: a.endTime, client: a.client, status: a.status, notes: a.notes, allDay: a.allDay || false, endDate: '', targetDayId: day.id, period: a.period || '', aptType: a.aptType || 'cliente', timingMode: tm }); setShowAptModal(true); }}>
                            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168l10-10zM11.207 2.5 13.5 4.793 14.793 3.5 12.5 1.207zm1.586 3L10.5 3.207 4 9.707V10h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.293zm-9.761 5.175-.106.106-1.528 3.821 3.821-1.528.106-.106A.5.5 0 0 1 5 12.5V12h-.5a.5.5 0 0 1-.5-.5V11h-.5a.5.5 0 0 1-.468-.325z"/></svg>
                          </button>
                          <button className="td-icon-btn-sm danger" title={tr('Elimina')} onClick={e => { e.stopPropagation(); deleteApt(day.id, item.a!.id); }}>
                            <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor"><path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0z"/><path d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4zM2.5 3h11V2h-11z"/></svg>
                          </button>
                        </div>
                      </div>
                    ) : null)}

                    {/* Notes */}
                    {day.notes && <div className="td-day-notes">{day.notes}</div>}

                    {/* Day actions */}
                    <div className="td-day-actions">
                      <button className="td-action-link teal" onClick={e => { e.stopPropagation(); setFlightForm({ route: '', details: '', status: 'programmato', type: 'volo', departureTime: '', arrivalTime: '', flightDate: '', flightEndDate: '' }); setEditingFlight(null); setShowFlightForm(day.id); }}>{tr('+ Trasporto')}</button>
                      <button className="td-action-link purple" onClick={e => { e.stopPropagation(); setHotelForm({ name: '', checkIn: day.date, checkOut: day.date, status: 'programmato' }); setEditingHotel(null); setShowHotelForm(day.id); }}>{tr('+ Hotel')}</button>
                      <button className="td-action-link teal" onClick={e => { e.stopPropagation(); setAptContext({ dayId: day.id }); setAptForm({ time: '', endTime: '', client: '', status: 'programmato', notes: '', allDay: false, endDate: '', targetDayId: day.id, period: '', aptType: 'cliente', timingMode: 'orario' }); setShowAptModal(true); }}>{tr('+ Appuntamento')}</button>
                      <button className="td-action-link muted" onClick={e => { e.stopPropagation(); setEditingDay(day); setDayForm({ date: day.date, dateTo: '', location: day.location, notes: day.notes }); setShowDayModal(true); }}>✏ {tr('Modifica')}</button>
                      <button className="td-action-link red" onClick={e => { e.stopPropagation(); deleteDay(day.id); }}>🗑 {tr('Elimina')}</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <button className="td-add-day-btn" onClick={() => { setEditingDay(null); setDayForm({ date: '', dateTo: '', location: '', notes: '' }); setShowDayModal(true); }}>
            {tr('+ Aggiungi Giorno')}
          </button>
        </div>
      )}

      {/* ===== REPORT ===== */}
      {activeTab === 'report' && (
        <div className="td-report">
          {/* Itinerary */}
          <div className="td-report-card">
            <div className="td-report-card-header blue">{tr('Itinerario Completo')}</div>
            <div style={{ overflowX: 'auto' }}>
              <table className="td-report-table">
                <colgroup>
                  <col style={{ width: '95px' }} />
                  <col style={{ width: '110px' }} />
                  <col style={{ width: '200px' }} />
                  <col style={{ width: '160px' }} />
                  <col style={{ width: '480px' }} />
                  <col />
                </colgroup>
                <thead>
                  <tr>
                    <th>{tr('Data')}</th><th>{tr('Localita')}</th><th>{tr('Trasporto')}</th><th>{tr('Hotel')}</th><th>{tr('Appuntamenti')}</th><th>{tr('Note')}</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedDays.map(day => (
                    <tr key={day.id} onDoubleClick={() => goToDay(day.id)} style={{ cursor: 'pointer' }} title={tr('Doppio click per aprire nella lista')}>
                      <td style={{ whiteSpace: 'nowrap', color: '#8E4A36', fontWeight: 600 }}>{fmtShort(day.date)}</td>
                      <td style={{ fontWeight: 600 }}>{day.location}</td>
                      <td>
                        {[...day.flights].sort((a, b) => flightSortTime(a).localeCompare(flightSortTime(b))).map(f => (
                          <div key={f.id} className="td-rpt-row">
                            <div className="td-rpt-main">
                              <span style={{ marginRight: '4px' }}>{TRANSPORT_ICONS[f.type || 'volo']}</span>
                              <span className="td-report-route">{f.route}</span>
                              {f.departureTime && <span style={{ fontSize: '0.78rem', color: '#8E4A36', marginLeft: 5, fontVariantNumeric: 'tabular-nums' }}>{f.departureTime}{f.arrivalTime ? ` → ${f.arrivalTime}` : ''}</span>}
                              {f.details && <span className="td-report-muted"> {f.details}</span>}
                            </div>
                            <StatusDropdown status={f.status} statuses={FLIGHT_STATUSES} onChange={s => updateFlightStatus(day.id, f.id, s)} type="flight" />
                          </div>
                        ))}
                      </td>
                      <td>
                        {getHotelsForDay(day.date).map(h => (
                          <div key={h.id} className="td-rpt-row">
                            <span className="td-rpt-main" style={{ fontWeight: 500 }}>{h.name}</span>
                            <StatusDropdown status={h.status} statuses={HOTEL_STATUSES} onChange={s => updateHotelStatus(h.id, s)} type="hotel" />
                          </div>
                        ))}
                      </td>
                      <td>
                        {[...day.appointments].sort((a, b) => aptSortKey(a).localeCompare(aptSortKey(b))).map(a => (
                          <div key={a.id} className="td-rpt-row">
                            <span className="td-rpt-time">{fmtAptTime(a)}</span>
                            <span className="td-rpt-client">{a.client}{a.notes ? <span style={{ fontWeight: 400, opacity: 0.7 }}> · {a.notes}</span> : ''}</span>
                            <StatusDropdown status={a.status} statuses={APT_STATUSES} onChange={s => updateAptStatus(day.id, a.id, s)} type="apt" />
                          </div>
                        ))}
                      </td>
                      <td className="td-report-muted">{day.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Flights */}
          {totalFlights > 0 && (
            <div className="td-report-card">
              <div className="td-report-card-header teal">{tr('Trasporti')}</div>
              <div style={{ overflowX: 'auto' }}>
              <table className="td-report-table">
                <colgroup>
                  <col style={{ width: '90px' }} />
                  <col style={{ width: '40px' }} />
                  <col style={{ width: '160px' }} />
                  <col style={{ width: 'auto' }} />
                  <col style={{ width: '110px' }} />
                </colgroup>
                <thead><tr><th>{tr('Data')}</th><th></th><th>{tr('Tratta')}</th><th>{tr('Dettagli')}</th><th>{tr('Stato')}</th></tr></thead>
                <tbody>
                  {sortedDays.flatMap(day => [...day.flights].sort((a, b) => flightSortTime(a).localeCompare(flightSortTime(b))).map(f => (
                    <tr key={f.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtShort(day.date)}</td>
                      <td style={{ fontSize: '1.1rem', textAlign: 'center' }}>{TRANSPORT_ICONS[f.type || 'volo']}</td>
                      <td className="td-report-route">{f.route}</td>
                      <td className="td-report-muted">{f.departureTime && <span style={{ fontVariantNumeric: 'tabular-nums', marginRight: 6 }}>{f.departureTime}{f.arrivalTime ? ` → ${f.arrivalTime}` : ''}</span>}{f.details}</td>
                      <td><StatusDropdown status={f.status} statuses={FLIGHT_STATUSES} onChange={s => updateFlightStatus(day.id, f.id, s)} type="flight" /></td>
                    </tr>
                  )))}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {/* Hotels */}
          {(trip.hotels || []).length > 0 && (
            <div className="td-report-card">
              <div className="td-report-card-header purple">{tr('Hotel')}</div>
              <div style={{ overflowX: 'auto' }}>
              <table className="td-report-table">
                <colgroup>
                  <col style={{ width: 'auto' }} />
                  <col style={{ width: '110px' }} />
                  <col style={{ width: '110px' }} />
                  <col style={{ width: '60px' }} />
                  <col style={{ width: '110px' }} />
                </colgroup>
                <thead><tr><th>{tr('Hotel')}</th><th>{tr('Check-in')}</th><th>{tr('Check-out')}</th><th>{tr('Notti')}</th><th>{tr('Stato')}</th></tr></thead>
                <tbody>
                  {(trip.hotels || []).sort((a,b) => a.checkIn.localeCompare(b.checkIn)).map(h => {
                    const nights = Math.round((new Date(h.checkOut).getTime() - new Date(h.checkIn).getTime()) / 86400000) + 1;
                    return (
                      <tr key={h.id}>
                        <td style={{ fontWeight: 600 }}>{h.name}</td>
                        <td>{fmtMed(h.checkIn)}</td>
                        <td>{checkOutDisplay(h.checkOut)}</td>
                        <td>{nights}</td>
                        <td><StatusDropdown status={h.status} statuses={HOTEL_STATUSES} onChange={s => updateHotelStatus(h.id, s)} type="hotel" /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {/* Appointments */}
          {totalApts > 0 && (
            <div className="td-report-card">
              <div className="td-report-card-header green">{tr('Appuntamenti')}</div>
              <div style={{ overflowX: 'auto' }}>
              <table className="td-report-table">
                <colgroup>
                  <col style={{ width: '90px' }} />
                  <col style={{ width: '110px' }} />
                  <col style={{ width: '85px' }} />
                  <col style={{ width: '85px' }} />
                  <col style={{ width: 'auto' }} />
                  <col style={{ width: '110px' }} />
                </colgroup>
                <thead><tr><th>{tr('Data')}</th><th>{tr('Localita')}</th><th>{tr('Orario')}</th><th>{tr('Cliente / Descrizione')}</th><th>{tr('Note')}</th><th>{tr('Stato')}</th></tr></thead>
                <tbody>
                  {sortedDays.flatMap(day => [...day.appointments].sort((a, b) => aptSortKey(a).localeCompare(aptSortKey(b))).map(a => (
                    <tr key={a.id}>
                      <td style={{ whiteSpace: 'nowrap' }}>{fmtShort(day.date)}</td>
                      <td>{day.location}</td>
                      <td style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{fmtAptTime(a)}</td>
                      <td style={{ fontWeight: 600 }}>{a.client}</td>
                      <td className="td-report-muted">{a.notes || ''}</td>
                      <td><StatusDropdown status={a.status} statuses={APT_STATUSES} onChange={s => updateAptStatus(day.id, a.id, s)} type="apt" /></td>
                    </tr>
                  )))}
                </tbody>
              </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===== MODALS ===== */}

      {/* PDF Upload */}
      {showPdfUpload && (
        <TripPdfUpload
          trip={trip}
          onSave={(updatedDays: any[], updatedHotels?: any[], newEndDate?: string) => saveTrip({ ...trip, days: updatedDays, hotels: updatedHotels ?? trip.hotels, ...(newEndDate ? { endDate: newEndDate } : {}) })}
          onClose={() => setShowPdfUpload(false)}
        />
      )}

      {/* Export date-range modal */}
      {showExportModal && (
        <div className="modal-overlay" onClick={() => setShowExportModal(null)}>
          <div className="modal-box" style={{ maxWidth: 380 }} onClick={e => e.stopPropagation()}>
            <h2 className="modal-title">
              {showExportModal === 'pdf' ? `📄 ${tr('Esporta PDF')}` : `📊 ${tr('Esporta Excel')}`}
            </h2>
            <p style={{ fontSize: '0.85rem', color: '#666', marginBottom: '1rem' }}>
              {tr('Seleziona il periodo da includere nell\'export.')}
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1.25rem' }}>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, display: 'block', marginBottom: 4 }}>{tr('Dal')}</label>
                <input
                  type="date"
                  className="modal-input"
                  value={exportFrom}
                  min={trip.startDate}
                  max={exportTo || trip.endDate}
                  onChange={e => setExportFrom(e.target.value)}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label style={{ fontSize: '0.78rem', fontWeight: 600, display: 'block', marginBottom: 4 }}>{tr('Al')}</label>
                <input
                  type="date"
                  className="modal-input"
                  value={exportTo}
                  min={exportFrom || trip.startDate}
                  max={trip.endDate}
                  onChange={e => setExportTo(e.target.value)}
                />
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
              <button className="modal-btn-secondary" onClick={() => setShowExportModal(null)}>{tr('Annulla')}</button>
              <button
                className="modal-btn-primary"
                disabled={!exportFrom || !exportTo || exportFrom > exportTo}
                onClick={() => {
                  if (showExportModal === 'pdf') exportTripPdf(trip, exportFrom, exportTo);
                  else exportTripExcel(trip, exportFrom, exportTo);
                  setShowExportModal(null);
                }}
              >
                {tr('Esporta')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Trip */}
      {showEditTripModal && (
        <div className="modal-overlay" onClick={() => setShowEditTripModal(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <h2 className="modal-title">{tr('Modifica Viaggio')}</h2>
            <div className="form-group">
              <label>{tr('Nome viaggio')}</label>
              <input value={tripForm.name} onChange={e => setTripForm(f => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="form-group">
              <label>{tr('Destinazione')}</label>
              <input value={tripForm.destination} onChange={e => setTripForm(f => ({ ...f, destination: e.target.value }))} />
            </div>
            <div className="form-row">
              <div className="form-group">
                <label>{tr('Data inizio')}</label>
                <input type="date" value={tripForm.startDate} onChange={e => setTripForm(f => ({ ...f, startDate: e.target.value }))} />
              </div>
              <div className="form-group">
                <label>{tr('Data fine')}</label>
                <input type="date" value={tripForm.endDate} onChange={e => setTripForm(f => ({ ...f, endDate: e.target.value }))} />
              </div>
            </div>
            <div className="form-group">
              <label>{tr('Partecipanti')}</label>
              <textarea rows={2} placeholder={tr('Chi viaggia (colleghi, persone delle aziende…)')} value={tripForm.participants} onChange={e => setTripForm(f => ({ ...f, participants: e.target.value }))} />
            </div>
            <div className="form-group">
              <label>{tr('Note')}</label>
              <textarea rows={2} value={tripForm.notes} onChange={e => setTripForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
            <div className="modal-actions">
              <button className="trip-btn-secondary" onClick={() => setShowEditTripModal(false)}>{tr('Annulla')}</button>
              <button className="trip-btn-primary" onClick={saveTripMeta}>{tr('Salva')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Day Modal */}
      {showDayModal && (
        <div className="modal-overlay" onClick={() => { setShowDayModal(false); setDayMultiMode(false); }}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <h2 className="modal-title">{editingDay ? tr('Modifica Giorno') : tr('Nuovo Giorno')}</h2>
            {!editingDay && (
              <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="button" onClick={() => setDayMultiMode(false)}
                    style={{ flex: 1, padding: '0.4rem', borderRadius: '0.4rem', border: '1px solid rgba(160,154,148,0.4)', fontSize: '0.82rem', cursor: 'pointer', background: !dayMultiMode ? '#6F303A' : 'transparent', color: !dayMultiMode ? '#fff' : '#6F303A', fontWeight: !dayMultiMode ? 600 : 400 }}>
                    {tr('Giorno singolo')}
                  </button>
                  <button type="button" onClick={() => setDayMultiMode(true)}
                    style={{ flex: 1, padding: '0.4rem', borderRadius: '0.4rem', border: '1px solid rgba(160,154,148,0.4)', fontSize: '0.82rem', cursor: 'pointer', background: dayMultiMode ? '#6F303A' : 'transparent', color: dayMultiMode ? '#fff' : '#6F303A', fontWeight: dayMultiMode ? 600 : 400 }}>
                    {tr('Più giorni (Dal → Al)')}
                  </button>
                </div>
              </div>
            )}
            {!dayMultiMode ? (
              <div className="form-group">
                <label>{tr('Data *')}</label>
                <input type="date" value={dayForm.date} onChange={e => setDayForm(f => ({ ...f, date: e.target.value }))} />
              </div>
            ) : (
              <div className="form-row">
                <div className="form-group">
                  <label>{tr('Dal *')}</label>
                  <input type="date" value={dayForm.date} onChange={e => setDayForm(f => ({ ...f, date: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label>{tr('Al *')}</label>
                  <input type="date" value={dayForm.dateTo} min={dayForm.date || undefined} onChange={e => setDayForm(f => ({ ...f, dateTo: e.target.value }))} />
                </div>
              </div>
            )}
            <div className="form-group">
              <label>{tr('Localita')}</label>
              <input value={dayForm.location} onChange={e => setDayForm(f => ({ ...f, location: e.target.value }))} placeholder={tr('es. Seoul')} />
            </div>
            <div className="form-group">
              <label>{tr('Note')}</label>
              <textarea rows={2} value={dayForm.notes} onChange={e => setDayForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
            <div className="modal-actions">
              <button className="trip-btn-secondary" onClick={() => { setShowDayModal(false); setDayMultiMode(false); }}>{tr('Annulla')}</button>
              <button className="trip-btn-primary"
                disabled={!dayForm.date || (dayMultiMode && (!dayForm.dateTo || dayForm.dateTo < dayForm.date))}
                onClick={saveDay}>
                {editingDay ? tr('Salva') : dayMultiMode ? tr('Aggiungi giorni') : tr('Aggiungi')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Appointment Modal */}
      {showAptModal && (
        <div className="modal-overlay" onClick={() => setShowAptModal(false)}>
          <div className="modal-box" onClick={e => e.stopPropagation()}>
            <h2 className="modal-title">{aptContext?.apt ? tr('Modifica Appuntamento') : tr('Nuovo Appuntamento')}</h2>

            {/* Tipo toggle */}
            <div className="form-group" style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                {(['cliente', 'impegno'] as const).map(t => (
                  <button key={t} type="button"
                    style={{ flex: 1, padding: '0.45rem', borderRadius: 8, border: '1.5px solid', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer', transition: 'all 0.15s',
                      background: aptForm.aptType === t ? '#6F303A' : 'white',
                      color: aptForm.aptType === t ? 'white' : '#6F303A',
                      borderColor: aptForm.aptType === t ? '#6F303A' : 'rgba(160,154,148,0.4)' }}
                    onClick={() => setAptForm(f => ({ ...f, aptType: t, client: '' }))}>
                    {t === 'cliente' ? `👤 ${tr('Cliente')}` : `📌 ${tr('Impegno vario')}`}
                  </button>
                ))}
              </div>
            </div>

            {aptContext?.apt && (
              <div className="form-group">
                <label>{tr('Giorno')}</label>
                <select value={aptForm.targetDayId} onChange={e => setAptForm(f => ({ ...f, targetDayId: e.target.value }))}>
                  {sortedDays.map(sd => (
                    <option key={sd.id} value={sd.id}>
                      {new Date(sd.date + 'T00:00:00').toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' })}{sd.location ? ` — ${sd.location}` : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-group">
              <label>{aptForm.aptType === 'impegno' ? tr('Descrizione *') : tr('Cliente *')}</label>
              {aptForm.aptType === 'impegno' ? (
                <input value={aptForm.client} autoFocus placeholder={tr('Descrizione impegno...')} onChange={e => setAptForm(f => ({ ...f, client: e.target.value }))} />
              ) : (
                <div style={{ position: 'relative' }}>
                  <input
                    value={aptForm.client}
                    autoFocus
                    placeholder={tr('Nome cliente o cerca...')}
                    onChange={e => {
                      const val = e.target.value;
                      setAptForm(f => ({ ...f, client: val }));
                      if (val.length >= 1) {
                        const filtered = clients.filter(c => c.name.toLowerCase().includes(val.toLowerCase())).slice(0, 8);
                        setClientSuggestions(filtered);
                        setShowSuggestions(filtered.length > 0);
                      } else {
                        setShowSuggestions(false);
                      }
                    }}
                    onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
                  />
                  {showSuggestions && (
                    <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100, background: 'white', border: '1px solid rgba(160,154,148,0.3)', borderRadius: '0.5rem', boxShadow: '0 4px 16px rgba(0,0,0,0.1)', maxHeight: 200, overflowY: 'auto' }}>
                      {clientSuggestions.map(c => (
                        <div key={c.id} onMouseDown={() => { setAptForm(f => ({ ...f, client: c.name })); setShowSuggestions(false); }}
                          style={{ padding: '0.5rem 0.75rem', cursor: 'pointer', fontSize: '0.875rem', color: '#6F303A', borderBottom: '1px solid rgba(160,154,148,0.1)' }}
                          onMouseEnter={e => (e.currentTarget.style.background = '#F0EEEA')}
                          onMouseLeave={e => (e.currentTarget.style.background = 'white')}>
                          {c.name}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Timing selector */}
            <div className="form-group">
              <label>{tr('Orario')}</label>
              <select value={aptForm.timingMode} onChange={e => setAptForm(f => ({ ...f, timingMode: e.target.value, time: '', endTime: '', allDay: e.target.value === 'allday', period: '' }))}>
                <option value="orario">{tr('Orario specifico')}</option>
                <option value="mattina">{tr('Mattina')}</option>
                <option value="pranzo">{tr('Pranzo')}</option>
                <option value="pomeriggio">{tr('Pomeriggio')}</option>
                <option value="sera">{tr('Sera')}</option>
                <option value="allday">{tr('Giornata intera')}</option>
              </select>
            </div>
            {aptForm.timingMode === 'orario' && (
              <div className="form-row">
                <div className="form-group">
                  <label>{tr('Ora inizio')}</label>
                  <input value={aptForm.time} onChange={e => setAptForm(f => ({ ...f, time: e.target.value }))} onBlur={e => setAptForm(f => ({ ...f, time: formatTime(e.target.value) }))} placeholder="10:30" />
                </div>
                <div className="form-group">
                  <label>{tr('Ora fine')}</label>
                  <input value={aptForm.endTime} onChange={e => setAptForm(f => ({ ...f, endTime: e.target.value }))} onBlur={e => setAptForm(f => ({ ...f, endTime: formatTime(e.target.value) }))} placeholder="12:00" />
                </div>
              </div>
            )}
            {!aptContext?.apt && (() => {
              const baseDate = trip?.days.find(d => d.id === aptContext?.dayId)?.date || '';
              return (
                <div className="form-group">
                  <label>{tr('Fino al (se più giorni)')}</label>
                  <input type="date" value={aptForm.endDate} min={baseDate || undefined}
                    onChange={e => setAptForm(f => ({ ...f, endDate: e.target.value }))}
                    placeholder={tr('Lascia vuoto per giorno singolo')} />
                </div>
              );
            })()}
            <div className="form-group">
              <label>{tr('Stato')}</label>
              <select value={aptForm.status} onChange={e => setAptForm(f => ({ ...f, status: e.target.value }))}>
                {APT_STATUSES.map(s => <option key={s} value={s}>{tr(STATUS_LABELS[s])}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>{tr('Note')}</label>
              <textarea rows={2} value={aptForm.notes} onChange={e => setAptForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
            <div className="modal-actions">
              <button className="trip-btn-secondary" onClick={() => setShowAptModal(false)}>{tr('Annulla')}</button>
              <button className="trip-btn-primary" onClick={saveApt}>{aptContext?.apt ? tr('Salva') : tr('Aggiungi')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
