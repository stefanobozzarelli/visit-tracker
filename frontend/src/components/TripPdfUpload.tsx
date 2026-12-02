import React, { useState, useRef } from 'react';
import { config } from '../config';
import { tr } from '../i18n';

interface ParsedFlight {
  date: string | null;
  route: string;
  details: string;
}
interface ParsedHotel {
  name: string;
  checkIn: string | null;
  checkOut: string | null;
}
interface ParseResult {
  type: 'flight' | 'hotel' | 'mixed' | 'unknown';
  flights: ParsedFlight[];
  hotels: ParsedHotel[];
  fileName: string;
  error?: string;
}

interface Props {
  trip: any;
  onSave: (updatedDays: any[], updatedHotels?: any[], newEndDate?: string) => void;
  onClose: () => void;
}

type ItemKey = string;

const ACCEPTED = '.pdf,.jpg,.jpeg,.png,.webp,.gif';
const ACCEPTED_MIME = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];

export const TripPdfUpload: React.FC<Props> = ({ trip, onSave, onClose }) => {
  const [results, setResults] = useState<ParseResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingName, setLoadingName] = useState('');
  const [applied, setApplied] = useState<Set<ItemKey>>(new Set());
  const [selected, setSelected] = useState<Set<ItemKey>>(new Set());
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const parseFile = async (file: File): Promise<ParseResult> => {
    const token = localStorage.getItem('token');
    const formData = new FormData();
    formData.append('file', file);

    const res = await fetch(`${config.API_BASE_URL}/parse-booking`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });

    const json = await res.json();
    if (!json.success) throw new Error(json.message || tr('Errore sconosciuto'));
    return { ...json.data, fileName: file.name };
  };

  const handleFiles = async (files: FileList) => {
    setLoading(true);
    const newResults: ParseResult[] = [];

    for (const file of Array.from(files)) {
      if (!ACCEPTED_MIME.includes(file.type) && !file.name.match(/\.(pdf|jpg|jpeg|png|webp|gif)$/i)) {
        newResults.push({ type: 'unknown', flights: [], hotels: [], fileName: file.name, error: tr('Tipo file non supportato. Usa PDF, JPG, PNG o WEBP.') });
        continue;
      }
      setLoadingName(file.name);
      try {
        const result = await parseFile(file);
        newResults.push(result);
      } catch (err) {
        newResults.push({ type: 'unknown', flights: [], hotels: [], fileName: file.name, error: err instanceof Error ? err.message : String(err) });
      }
    }

    // Auto-select items that have dates
    const startIdx = results.length;
    const newSelected = new Set(selected);
    newResults.forEach((r, ri) => {
      r.flights.forEach((f, fi) => { if (f.date) newSelected.add(`r${startIdx + ri}-f${fi}`); });
      r.hotels.forEach((h, hi) => { if (h.checkIn) newSelected.add(`r${startIdx + ri}-h${hi}`); });
    });
    setSelected(newSelected);
    setResults(prev => [...prev, ...newResults]);
    setLoading(false);
    setLoadingName('');
  };

  const toggleSelect = (key: ItemKey) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const applySelected = () => {
    let updatedDays = [...trip.days];
    let updatedHotels = [...(trip.hotels || [])];
    const newApplied = new Set(applied);
    results.forEach((result, ri) => {
      result.flights.forEach((flight, fi) => {
        const key = `r${ri}-f${fi}`;
        if (!selected.has(key) || !flight.date) return;

        // If no matching day exists, create one automatically (e.g. return day after last night)
        const matchingDay = updatedDays.find((d: any) => d.date === flight.date);
        if (!matchingDay) {
          const d = new Date(flight.date + 'T00:00:00');
          const dayOfWeek = ['Domenica','Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato'][d.getDay()];
          const newDay = {
            id: `d_${Date.now()}_auto_${fi}_${Math.random().toString(36).slice(2, 6)}`,
            date: flight.date,
            dayOfWeek,
            location: '',
            notes: '',
            flights: [],
            appointments: [],
          };
          updatedDays = [...updatedDays, newDay].sort((a: any, b: any) => a.date.localeCompare(b.date));
        }

        updatedDays = updatedDays.map((day: any) => {
          if (day.date === flight.date) {
            return {
              ...day,
              flights: [...day.flights, {
                id: `f_${Date.now()}_${ri}_${fi}_${Math.random().toString(36).slice(2, 6)}`,
                route: flight.route,
                details: flight.details,
                status: 'programmato',
                type: 'volo',
              }],
            };
          }
          return day;
        });
        newApplied.add(key);
      });

      result.hotels.forEach((hotel, hi) => {
        const key = `r${ri}-h${hi}`;
        if (!selected.has(key) || !hotel.checkIn) return;
        // Add to trip.hotels array (not day.hotel)
        updatedHotels = [...updatedHotels, {
          id: `h_${Date.now()}_${ri}_${hi}_${Math.random().toString(36).slice(2, 6)}`,
          name: hotel.name,
          checkIn: hotel.checkIn,
          checkOut: hotel.checkOut || hotel.checkIn,
          status: 'programmato',
        }];
        newApplied.add(key);
      });
    });

    // Extend trip end date if new days were added beyond current endDate
    const maxDay = updatedDays.reduce((max: string, d: any) => d.date > max ? d.date : max, trip.endDate || '');
    const updatedTrip = maxDay > (trip.endDate || '') ? { ...trip, endDate: maxDay } : trip;
    onSave(updatedDays, updatedHotels, updatedTrip.endDate !== trip.endDate ? maxDay : undefined);
    setApplied(newApplied);
    setTimeout(() => { setResults([]); setApplied(new Set()); setSelected(new Set()); onClose(); }, 300);
  };

  const selectedCount = [...selected].filter(k => !applied.has(k)).length;
  const hasAnyData = results.some(r => r.flights.length > 0 || r.hotels.length > 0);

  const typeLabel = (type: string) => {
    if (type === 'flight') return tr('Volo');
    if (type === 'hotel') return tr('Hotel');
    if (type === 'mixed') return tr('Volo + Hotel');
    return tr('Non riconosciuto');
  };

  const fileIcon = (name: string) => {
    if (name.match(/\.pdf$/i)) return '📄';
    if (name.match(/\.(jpg|jpeg|png|webp|gif)$/i)) return '🖼️';
    return '📎';
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-box wide" onClick={e => e.stopPropagation()} style={{ maxWidth: 580 }}>
        <h2 className="modal-title">{tr('Carica Prenotazioni')}</h2>

        {/* Drop zone */}
        <div
          className={`pdf-dropzone ${dragging ? 'dragover' : ''}`}
          onClick={() => fileRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files); }}
        >
          <div className="pdf-dropzone-icon">📎</div>
          <p className="pdf-dropzone-text">{tr('Trascina file o clicca per selezionare')}</p>
          <p className="pdf-dropzone-hint">{tr('PDF, foto, screenshot — qualsiasi formato di prenotazione')}</p>
          <input ref={fileRef} type="file" accept={ACCEPTED} multiple style={{ display: 'none' }}
            onChange={e => e.target.files && handleFiles(e.target.files)} />
        </div>

        {/* Loading */}
        {loading && (
          <div className="pdf-loading">
            <span className="pdf-loading-spinner">⟳</span>
            {tr('Analizzando con AI')}{loadingName ? `: ${loadingName}` : '…'}
          </div>
        )}

        {/* Results */}
        {results.map((result, ri) => (
          <div key={ri} className="pdf-result-block">
            <div className="pdf-result-header">
              <span className="pdf-result-filename">{fileIcon(result.fileName)} {result.fileName}</span>
              {!result.error && (
                <span className={`pdf-result-type type-${result.type}`}>{typeLabel(result.type)}</span>
              )}
            </div>

            {result.error ? (
              <div className="pdf-no-results" style={{ color: 'var(--color-danger)' }}>
                ⚠️ {result.error}
              </div>
            ) : (
              <div className="pdf-result-items">
                {result.flights.map((flight, fi) => {
                  const key = `r${ri}-f${fi}`;
                  const isApplied = applied.has(key);
                  const isSel = selected.has(key);
                  const dateStr = flight.date
                    ? new Date(flight.date + 'T00:00:00').toLocaleDateString('it-IT', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })
                    : null;
                  return (
                    <div key={fi}
                      className={`pdf-item flight ${isApplied ? 'applied' : isSel ? 'selected' : ''} ${!flight.date ? 'no-date' : ''}`}
                      onClick={() => !isApplied && flight.date && toggleSelect(key)}
                    >
                      <span className="pdf-item-check">{isApplied ? '✓' : isSel ? '☑' : '☐'}</span>
                      <span className="pdf-item-icon">✈</span>
                      <div className="pdf-item-info">
                        <div className="pdf-item-title">{flight.route || tr('Rotta non trovata')}</div>
                        <div className="pdf-item-sub">{flight.details}</div>
                        {dateStr
                          ? <div className="pdf-item-date">{dateStr}</div>
                          : <div className="pdf-item-nodate">{tr('Data non trovata')}</div>
                        }
                      </div>
                    </div>
                  );
                })}

                {result.hotels.map((hotel, hi) => {
                  const key = `r${ri}-h${hi}`;
                  const isApplied = applied.has(key);
                  const isSel = selected.has(key);
                  const fmtDate = (d: string | null) => d
                    ? new Date(d + 'T00:00:00').toLocaleDateString('it-IT', { day: '2-digit', month: 'short' })
                    : null;
                  return (
                    <div key={hi}
                      className={`pdf-item hotel ${isApplied ? 'applied' : isSel ? 'selected' : ''} ${!hotel.checkIn ? 'no-date' : ''}`}
                      onClick={() => !isApplied && hotel.checkIn && toggleSelect(key)}
                    >
                      <span className="pdf-item-check">{isApplied ? '✓' : isSel ? '☑' : '☐'}</span>
                      <span className="pdf-item-icon">🏨</span>
                      <div className="pdf-item-info">
                        <div className="pdf-item-title">{hotel.name}</div>
                        <div className="pdf-item-sub">
                          {hotel.checkIn && hotel.checkOut
                            ? `${fmtDate(hotel.checkIn)} — ${fmtDate(hotel.checkOut)}`
                            : hotel.checkIn
                              ? `Check-in: ${fmtDate(hotel.checkIn)}`
                              : <span className="pdf-item-nodate">{tr('Date non trovate')}</span>
                          }
                        </div>
                      </div>
                    </div>
                  );
                })}

                {result.flights.length === 0 && result.hotels.length === 0 && (
                  <div className="pdf-no-results">{tr('Nessuna prenotazione trovata in questo file')}</div>
                )}
              </div>
            )}
          </div>
        ))}

        {/* Actions */}
        {hasAnyData && (
          <div className="pdf-actions">
            <span className="pdf-sel-count">
              {selectedCount > 0 ? tr('{n} selezionati', { n: selectedCount }) : tr('Clicca per selezionare')}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="trip-btn-secondary" onClick={() => { setResults([]); setApplied(new Set()); setSelected(new Set()); onClose(); }}>
                {tr('Chiudi')}
              </button>
              <button
                className="trip-btn-primary"
                onClick={applySelected}
                disabled={selectedCount === 0}
                style={selectedCount === 0 ? { opacity: 0.4, cursor: 'not-allowed' } : {}}
              >
                {tr('Applica')} ({selectedCount})
              </button>
            </div>
          </div>
        )}

        {!hasAnyData && !loading && (
          <div className="modal-actions">
            <button className="trip-btn-secondary" onClick={onClose}>{tr('Chiudi')}</button>
          </div>
        )}
      </div>
    </div>
  );
};
