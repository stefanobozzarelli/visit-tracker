import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiService } from '../services/api';
import { downloadBlob } from '../utils/downloadBlob';
import '../styles/CrudPages.css';
import '../styles/ProjectDetail.css';
import '../styles/restyle/ListChrome.css';
import { fmtEur } from '../utils/numberFormat';
import { useT, tr } from '../i18n';

const formatDate = (d: string) => new Date(d).toLocaleDateString('it-IT');

const STATUS_CLASS: Record<string, { cls: string; stripe: string }> = {
  draft: { cls: 'pause', stripe: 'var(--pantone-sudan-brown)' },
  confirmed: { cls: 'done', stripe: 'var(--pantone-aqua-splash)' },
  shipped: { cls: 'ok', stripe: 'var(--pantone-palm)' },
};

export const Orders: React.FC = () => {
  const { t } = useT();
  const navigate = useNavigate();
  const [orders, setOrders] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [showShipped, setShowShipped] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    loadOrders();
  }, []);

  const loadOrders = async () => {
    try {
      setIsLoading(true);
      const res = await apiService.getOrders(statusFilter ? { status: statusFilter } : undefined);
      if (res.success && res.data) {
        setOrders(Array.isArray(res.data) ? res.data : []);
      }
    } catch (err) {
      setError(tr('Errore nel caricamento degli ordini'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, [statusFilter]);

  const filtered = orders.filter(o => {
    // Hide shipped by default unless toggle is on or filter is specifically "shipped"
    if (!showShipped && statusFilter !== 'shipped' && o.status === 'shipped') return false;
    if (searchTerm) {
      const term = searchTerm.toLowerCase();
      if (!(
        (o.supplier_name || '').toLowerCase().includes(term) ||
        (o.client_name || '').toLowerCase().includes(term) ||
        (o.id || '').toLowerCase().includes(term) ||
        (o.payment_method || '').toLowerCase().includes(term)
      )) return false;
    }
    return true;
  });

  const totalAmount = filtered.reduce((sum, o) => {
    const amt = typeof o.total_amount === 'number' ? o.total_amount : parseFloat(String(o.total_amount || 0));
    return sum + (isNaN(amt) ? 0 : amt);
  }, 0);

  const handleExport = async (format: 'pdf' | 'excel') => {
    setExporting(true);
    try {
      const filters: any = {};
      if (statusFilter) filters.status = statusFilter;
      const blob = format === 'pdf'
        ? await apiService.exportFilteredOrdersPdf(filters)
        : await apiService.exportFilteredOrdersExcel(filters);
      downloadBlob(blob, `orders-report-${Date.now()}.${format === 'pdf' ? 'pdf' : 'xlsx'}`);
    } catch (err) {
      console.error('Export error:', err);
    } finally {
      setExporting(false);
    }
  };

  if (isLoading) return <div className="lc-page"><p className="lc-count" style={{ padding: '2rem', textAlign: 'center' }}>{tr('Caricamento...')}</p></div>;

  const statusLabel = (status: string) =>
    status === 'draft' ? tr('Bozza') : status === 'confirmed' ? tr('Confermato') : status === 'shipped' ? tr('Spedito') : status;

  return (
    <div className="crud-page lc-page">
      {/* Hero */}
      <div className="pd-hero lc-hero">
        <div className="pd-hero-main">
          <div className="pd-hero-chips">
            <span className="pd-chip pd-chip-code">{tr('Ordini')}</span>
            <span className="pd-chip">{tr('{n} ordini', { n: filtered.length })}</span>
          </div>
          <h1 className="pd-title">{t('page.orders')}</h1>
          <p className="pd-subtitle">{tr('Ordini a fornitori: importi, pagamenti e spedizioni')}</p>
        </div>
        <div className="lc-hero-actions">
          <button className="pd-btn pd-btn-sm lc-btn-pdf" onClick={() => handleExport('pdf')} disabled={exporting}>PDF</button>
          <button className="pd-btn pd-btn-sm lc-btn-xls" onClick={() => handleExport('excel')} disabled={exporting}>Excel</button>
        </div>
      </div>

      {error && <div className="lc-alert-box lc-alert-error">{error}</div>}

      {/* Filters */}
      <div className="lc-filters">
        <input
          type="text"
          placeholder={tr('Cerca per fornitore, cliente, ID ordine...')}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">{tr('Tutti gli stati')}</option>
          <option value="draft">{tr('Bozza')}</option>
          <option value="confirmed">{tr('Confermato')}</option>
          <option value="shipped">{tr('Spedito')}</option>
        </select>
        <label className="lc-check">
          <input
            type="checkbox"
            checked={showShipped}
            onChange={(e) => setShowShipped(e.target.checked)}
          />
          {tr('Mostra spediti')}
        </label>
        <div className="lc-summary">
          {tr('{n} ordini', { n: filtered.length })} · {tr('Totale:')} <strong>{fmtEur(totalAmount)}</strong>
        </div>
      </div>

      {/* Orders: one box per order */}
      {filtered.length === 0 ? (
        <div className="lc-empty"><strong>{tr('Nessun ordine trovato')}</strong></div>
      ) : (
        <div className="lc-rows">
          {filtered.map(order => {
            const status = order.status || 'draft';
            const st = STATUS_CLASS[status] || STATUS_CLASS.draft;
            const amount = typeof order.total_amount === 'number' ? order.total_amount : parseFloat(String(order.total_amount || 0));
            return (
              <div
                key={order.id}
                className="lc-row"
                role="button"
                tabIndex={0}
                style={{ ['--lc-stripe' as any]: st.stripe }}
                onClick={() => navigate(`/orders/${order.id}/edit`)}
                onKeyDown={(e) => { if (e.key === 'Enter') navigate(`/orders/${order.id}/edit`); }}
              >
                <div className="lc-row-main">
                  <div className="lc-row-top">
                    <span className="lc-row-code">#{order.id.substring(0, 8)}</span>
                    <span className={`pd-status ${st.cls}`}><i />{statusLabel(status)}</span>
                  </div>
                  <div className="lc-row-title">{order.supplier_name || '-'}</div>
                </div>
                <dl className="lc-facts">
                  <div><dt>{tr('Cliente')}</dt><dd>{order.client_name || '-'}</dd></div>
                  <div><dt>{tr('Data')}</dt><dd>{order.order_date ? formatDate(order.order_date) : '-'}</dd></div>
                  <div><dt>{tr('Pagamento')}</dt><dd>{order.payment_method || '-'}</dd></div>
                </dl>
                <div className="lc-row-side">
                  <span>{tr('Importo')}</span>
                  <strong>{fmtEur(isNaN(amount) ? 0 : amount)}</strong>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
