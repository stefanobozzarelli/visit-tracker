import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { apiService } from '../services/api';
import { Showroom, Company } from '../types';
import { tr } from '../i18n';
import '../styles/ProjectDetail.css';
import '../styles/ShowroomMap.css';

// Fix leaflet default icon issue
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/images/marker-shadow.png',
});

// Pantone palette (no blue): Tibetan Red, Spice Route, Sudan Brown, Tiger's Eye, Palm, Aqua Splash and darker/lighter tones
const SUPPLIER_COLORS = [
  '#6F303A', '#AF6047', '#A46F37', '#2F6E72', '#B0AF6A',
  '#937D64', '#94CCCF', '#5F6230', '#8E4A36', '#C99A6B',
  '#5A2630', '#6E6358', '#D08C70', '#7A7E3A', '#4E8F93',
];

const createColoredIcon = (color: string, isGeocoded = false) => {
  const size = isGeocoded ? 18 : 24;
  const innerSize = isGeocoded ? 7 : 10;
  const innerOffset = isGeocoded ? 4 : 5;
  const border = isGeocoded ? '2px dashed white' : '2px solid white';
  return L.divIcon({
    className: 'sr-map-marker',
    html: `<div style="
      width: ${size}px; height: ${size}px; border-radius: 50% 50% 50% 0;
      background: ${color}; transform: rotate(-45deg);
      border: ${border}; box-shadow: 0 2px 6px rgba(0,0,0,0.3);
      opacity: ${isGeocoded ? 0.8 : 1};
    "><div style="
      width: ${innerSize}px; height: ${innerSize}px; border-radius: 50%;
      background: white; position: absolute;
      top: ${innerOffset}px; left: ${innerOffset}px; transform: rotate(45deg);
    "></div></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, -size],
  });
};

const STATUS_LABELS: Record<string, string> = {
  open: 'In attività', closed: 'Chiuso', opening: 'In apertura', none: 'Nessuno',
};

// Geocoding is now done server-side via /api/showrooms/geocode-all

export const ShowroomMap: React.FC = () => {
  const navigate = useNavigate();
  const [showrooms, setShowrooms] = useState<Showroom[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [geocoding, setGeocoding] = useState(false);
  const [filterCompany, setFilterCompany] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterArea, setFilterArea] = useState('');
  const [mapLang, setMapLang] = useState<'local' | 'en'>('local');

  useEffect(() => {
    const load = async () => {
      try {
        const [srRes, coRes] = await Promise.all([
          apiService.getShowrooms(),
          apiService.getCompanies(),
        ]);
        if (srRes.success) setShowrooms(srRes.data || []);
        if (coRes.success) setCompanies(coRes.data || []);
      } catch {} finally { setLoading(false); }
    };
    load();
  }, []);

  // Geocode missing showrooms via backend (respects rate limits)
  const geocodeMissing = useCallback(async () => {
    const missing = showrooms.filter(s => (!s.latitude || !s.longitude) && s.city);
    if (missing.length === 0) { alert(tr('Tutti gli showroom hanno già le coordinate!')); return; }
    setGeocoding(true);
    try {
      const token = localStorage.getItem('token');
      const { config } = await import('../config');
      const { default: axios } = await import('axios');
      const res = await axios.post(`${config.API_BASE_URL}/showrooms/geocode-all`, {}, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.data.success) {
        alert(tr('Geocodificati {n} showroom in {cities} città. Ricarico...', { n: res.data.data.updated, cities: res.data.data.cities }));
        // Reload showrooms with new coordinates
        const srRes = await apiService.getShowrooms();
        if (srRes.success) setShowrooms(srRes.data || []);
      }
    } catch (err) {
      alert(tr('Geocodifica non riuscita. Riprova più tardi.'));
    } finally { setGeocoding(false); }
  }, [showrooms]);

  // Get coordinates for a showroom from DB
  const getCoords = useCallback((s: Showroom): [number, number] | null => {
    if (s.latitude && s.longitude) return [Number(s.latitude), Number(s.longitude)];
    return null;
  }, []);

  const isGeocoded = useCallback((_s: Showroom): boolean => {
    return false;
  }, []);

  const companyColorMap = useMemo(() => {
    const map = new Map<string, string>();
    const uniqueCompanyIds = [...new Set(showrooms.map(s => s.company_id).filter(Boolean))];
    uniqueCompanyIds.forEach((id, i) => {
      map.set(id!, SUPPLIER_COLORS[i % SUPPLIER_COLORS.length]);
    });
    return map;
  }, [showrooms]);

  const filtered = useMemo(() => {
    return showrooms.filter(s => {
      if (!getCoords(s)) return false;
      if (filterCompany && s.company_id !== filterCompany) return false;
      if (filterStatus && s.status !== filterStatus) return false;
      if (filterArea && s.area !== filterArea) return false;
      return true;
    });
  }, [showrooms, filterCompany, filterStatus, filterArea, getCoords]);

  const areas = useMemo(() => {
    return [...new Set(showrooms.map(s => s.area).filter(Boolean))].sort();
  }, [showrooms]);

  const legendItems = useMemo(() => {
    const items: { id: string; name: string; color: string; count: number }[] = [];
    companyColorMap.forEach((color, companyId) => {
      const company = companies.find(c => c.id === companyId);
      const count = filtered.filter(s => s.company_id === companyId).length;
      if (count > 0 || !filterCompany) {
        items.push({ id: companyId, name: company?.name || tr('Sconosciuto'), color, count });
      }
    });
    return items;
  }, [companyColorMap, companies, filtered, filterCompany]);

  const unmappable = showrooms.filter(s => !getCoords(s)).length;

  if (loading) return <div className="sr-map-loading">{tr('Caricamento mappa...')}</div>;

  return (
    <div className="sr-map-page">
      <header className="pd-hero sr-map-header">
        <div className="pd-hero-main">
          <h1 className="pd-title">{tr('Mappa showroom')}</h1>
          <p className="pd-subtitle">
            {tr('{n} showroom sulla mappa', { n: filtered.length })}
            {geocoding && ` · ${tr('Geocodifica città...')}`}
            {!geocoding && unmappable > 0 && ` · ${tr('{n} senza posizione', { n: unmappable })}`}
          </p>
        </div>
        <div className="sr-map-actions">
          {unmappable > 0 && (
            <button onClick={geocodeMissing} className="pd-btn pd-btn-primary pd-btn-sm" disabled={geocoding}>
              {geocoding ? tr('⏳ Geocodifica...') : tr('📍 Geocodifica {n} mancanti', { n: unmappable })}
            </button>
          )}
          <button onClick={() => navigate('/showrooms')} className="pd-btn pd-btn-sm">
            {tr('← Vista elenco')}
          </button>
        </div>
      </header>

      <div className="sr-map-toolbar">
        <select value={filterCompany} onChange={e => setFilterCompany(e.target.value)}
          className={`sr-map-filter${filterCompany ? ' active' : ''}`}>
          <option value="">{tr('Tutti i fornitori')}</option>
          {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
          className={`sr-map-filter${filterStatus ? ' active' : ''}`}>
          <option value="">{tr('Tutti gli stati')}</option>
          <option value="open">{tr('In attività')}</option>
          <option value="closed">{tr('Chiuso')}</option>
          <option value="opening">{tr('In apertura')}</option>
        </select>
        <select value={filterArea} onChange={e => setFilterArea(e.target.value)}
          className={`sr-map-filter${filterArea ? ' active' : ''}`}>
          <option value="">{tr('Tutte le aree')}</option>
          {areas.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        {(filterCompany || filterStatus || filterArea) && (
          <button onClick={() => { setFilterCompany(''); setFilterStatus(''); setFilterArea(''); }}
            className="sr-map-filter-clear">{tr('Azzera')}</button>
        )}
        <button
          onClick={() => setMapLang(mapLang === 'local' ? 'en' : 'local')}
          className="sr-map-filter sr-map-lang"
          title={mapLang === 'local' ? tr('Mostra le etichette della mappa in inglese') : tr('Mostra le etichette della mappa in lingua locale')}
        >
          {mapLang === 'local' ? tr('🌐 Inglese') : tr('🌐 Locale')}
        </button>
      </div>

      <div className="sr-map-container">
        <MapContainer
          center={[25, 105]}
          zoom={3}
          style={{ width: '100%', height: '100%' }}
          scrollWheelZoom={true}
        >
          <TileLayer
            key={mapLang}
            attribution={mapLang === 'en'
              ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>'
              : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            }
            url={mapLang === 'en'
              ? 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png'
              : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
            }
          />
          {filtered.map(s => {
            const coords = getCoords(s)!;
            const geocoded = isGeocoded(s);
            return (
              <Marker
                key={s.id}
                position={coords}
                icon={createColoredIcon(companyColorMap.get(s.company_id || '') || '#999', geocoded)}
              >
                <Popup>
                  <div className="sr-map-popup">
                    <strong>{s.name}</strong>
                    {geocoded && (
                      <div style={{ fontSize: '0.7rem', color: '#888', fontStyle: 'italic', marginTop: '2px' }}>
                        {tr('Posizione approssimativa (città)')}
                      </div>
                    )}
                    <div className="sr-map-popup-info">
                      <span>{tr('Cliente:')} {s.client?.name}</span>
                      <span>{tr('Fornitore:')} {s.company?.name || '-'}</span>
                      <span>{tr('Stato:')} {STATUS_LABELS[s.status] ? tr(STATUS_LABELS[s.status]) : s.status}</span>
                      {s.sqm && <span>{tr('Mq:')} {s.sqm}</span>}
                      {s.city && <span>{tr('Città:')} {s.city}</span>}
                      {s.type && <span>{tr('Tipo:')} {s.type === 'shop_in_shop' ? tr('Shop in Shop') : tr('Dedicato')}</span>}
                    </div>
                    <button
                      className="sr-map-popup-link"
                      onClick={() => navigate(`/showrooms/${s.id}`)}
                    >
                      {tr('Vedi dettagli →')}
                    </button>
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>

        {legendItems.length > 0 && (
          <div className="sr-map-legend">
            <h4>{tr('Fornitori')}</h4>
            {legendItems.map(item => (
              <div
                key={item.id}
                className={`sr-map-legend-item${filterCompany === item.id ? ' active' : ''}`}
                onClick={() => setFilterCompany(filterCompany === item.id ? '' : item.id)}
              >
                <span className="sr-map-legend-dot" style={{ background: item.color }} />
                <span className="sr-map-legend-name">{item.name}</span>
                <span className="sr-map-legend-count">{item.count}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
