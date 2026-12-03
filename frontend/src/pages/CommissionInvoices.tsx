import React, { useState, useEffect, useCallback } from 'react';
import { apiService } from '../services/api';
import { itNumberFormat } from '../utils/numberFormat';
import { tr } from '../i18n';

const formatCurrency = (amount: number) =>
  itNumberFormat({ style: 'currency', currency: 'EUR' }).format(Number(amount) || 0);

const formatDate = (date?: string) => {
  if (!date) return '-';
  return new Date(date).toLocaleDateString('it-IT');
};

const formatPercent = (n: number) =>
  itNumberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(Number(n) || 0) + '%';

const STATUSES = [
  { value: 'aggiunta', label: 'Aggiunta' },
  { value: 'controllata', label: 'Controllata' },
  { value: 'fatturata', label: 'Fatturata' },
  { value: 'pagata', label: 'Pagata' },
  { value: 'pagati_subagenti', label: 'Pagati Subagenti' },
];

function statusLabel(s: string): string {
  const label = STATUSES.find(st => st.value === s)?.label;
  return label ? tr(label) : s;
}

export const CommissionInvoices: React.FC = () => {
  const [commissions, setCommissions] = useState<any[]>([]);
  const [companies, setCompanies] = useState<any[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedDetail, setExpandedDetail] = useState<any | null>(null);

  // Filters
  const [filterCompany, setFilterCompany] = useState('');
  const [filterClient, setFilterClient] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');

  // Override modal
  const [showOverride, setShowOverride] = useState(false);
  const [overrideInvoiceId, setOverrideInvoiceId] = useState('');
  const [overridePercent, setOverridePercent] = useState('');
  const [overrideAmount, setOverrideAmount] = useState('');
  const [overrideNotes, setOverrideNotes] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  const [recalculating, setRecalculating] = useState(false);
  const [showPaidSub, setShowPaidSub] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [commRes, compRes, cliRes] = await Promise.all([
        apiService.getInvoiceCommissions({
          company_id: filterCompany || undefined,
          client_id: filterClient || undefined,
          status: filterStatus || undefined,
          start_date: filterStartDate || undefined,
          end_date: filterEndDate || undefined,
        }),
        apiService.getCompanies(),
        apiService.getClients(),
      ]);
      setCommissions(commRes.data || []);
      setCompanies(compRes.data || []);
      setClients(cliRes.data || []);
    } catch (err) {
      console.error('Errore caricamento provvigioni fatture:', err);
    }
    setLoading(false);
  }, [filterCompany, filterClient, filterStatus, filterStartDate, filterEndDate]);

  useEffect(() => { loadData(); }, [loadData]);

  const handleExpand = async (invoiceId: string) => {
    if (expandedId === invoiceId) {
      setExpandedId(null);
      setExpandedDetail(null);
      return;
    }
    setExpandedId(invoiceId);
    try {
      const res = await apiService.getInvoiceCommission(invoiceId);
      setExpandedDetail(res.data);
    } catch (err) {
      console.error('Errore caricamento dettaglio provvigione:', err);
      setExpandedDetail(null);
    }
  };

  const handleStatusChange = async (invoiceId: string, newStatus: string) => {
    try {
      await apiService.updateCommissionStatus(invoiceId, newStatus);
      await loadData();
    } catch (err) {
      console.error('Errore aggiornamento stato:', err);
    }
  };

  const openOverrideModal = (comm: any) => {
    setOverrideInvoiceId(comm.invoice_id);
    setOverridePercent(String(comm.commission_rate_percent || ''));
    setOverrideAmount(comm.manual_amount != null ? String(comm.manual_amount) : '');
    setOverrideNotes(comm.notes || '');
    setShowOverride(true);
  };

  const handleOverrideSave = async () => {
    if (!overrideInvoiceId) return;
    setSavingOverride(true);
    try {
      await apiService.overrideCommission(overrideInvoiceId, {
        rate_percent: overridePercent ? parseFloat(overridePercent) : undefined,
        manual_amount: overrideAmount ? parseFloat(overrideAmount) : undefined,
        notes: overrideNotes || undefined,
      });
      setShowOverride(false);
      await loadData();
      // Refresh expanded detail if the overridden invoice is currently expanded
      if (expandedId === overrideInvoiceId) {
        const res = await apiService.getInvoiceCommission(overrideInvoiceId);
        setExpandedDetail(res.data);
      }
    } catch (err) {
      console.error('Errore override provvigione:', err);
    }
    setSavingOverride(false);
  };

  // Country extra of the commission scale chosen on one invoice ('' = automatic)
  const handleCountryExtra = async (invoiceId: string, value: string) => {
    try {
      const res = await apiService.setCommissionCountryExtra(invoiceId, value || null);
      if (res.data) setExpandedDetail(res.data);
      await loadData();
    } catch (err) {
      console.error('Errore extra paese:', err);
    }
  };

  const handleRecalculate = async (invoiceId: string) => {
    try {
      await apiService.recalculateCommission(invoiceId);
      await loadData();
      if (expandedId === invoiceId) {
        const res = await apiService.getInvoiceCommission(invoiceId);
        setExpandedDetail(res.data);
      }
    } catch (err) {
      console.error('Errore ricalcolo:', err);
    }
  };

  const handleRecalculateAll = async () => {
    if (!window.confirm(tr('Ricalcolare le provvigioni per tutte le fatture?'))) return;
    setRecalculating(true);
    try {
      await apiService.recalculateAllCommissions();
      await loadData();
    } catch (err) {
      console.error('Errore ricalcolo globale:', err);
    }
    setRecalculating(false);
  };

  const filteredCommissions = showPaidSub
    ? commissions
    : commissions.filter(c => c.commission_status !== 'pagati_subagenti');

  return (
    <div className="admin-tab-content adm-own">
      {/* Filters */}
      <div className="adm-filterbar">
        <select value={filterCompany} onChange={e => setFilterCompany(e.target.value)}>
          <option value="">{tr('Tutte le Aziende')}</option>
          {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterClient} onChange={e => setFilterClient(e.target.value)}>
          <option value="">{tr('Tutti i Clienti')}</option>
          {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
          <option value="">{tr('Tutti gli Stati')}</option>
          {STATUSES.map(s => <option key={s.value} value={s.value}>{tr(s.label)}</option>)}
        </select>
        <input type="date" value={filterStartDate} onChange={e => setFilterStartDate(e.target.value)} />
        <input type="date" value={filterEndDate} onChange={e => setFilterEndDate(e.target.value)} />
        <label>
          <input type="checkbox" checked={showPaidSub} onChange={e => setShowPaidSub(e.target.checked)} />
          {tr('Mostra pagati subagenti')}
        </label>
      </div>

      <div className="adm-toolbar">
        <span className="adm-count">{tr(filteredCommissions.length === 1 ? '{n} provvigione' : '{n} provvigioni', { n: filteredCommissions.length })}{!showPaidSub && commissions.length !== filteredCommissions.length ? ` (${tr('{n} nascosti', { n: commissions.length - filteredCommissions.length })})` : ''}</span>
        <button
          className="pd-btn pd-btn-sm"
          onClick={handleRecalculateAll}
          disabled={recalculating}
        >
          {recalculating ? tr('Ricalcolo in corso...') : tr('Ricalcola Tutte')}
        </button>
      </div>

      {/* Table */}
      {loading ? (
        <div className="adm-empty">{tr('Caricamento provvigioni...')}</div>
      ) : filteredCommissions.length === 0 ? (
        <div className="adm-empty">{tr('Nessuna provvigione trovata')}</div>
      ) : (
        <div className="pd-panel" style={{ ['--pd-accent' as any]: 'var(--pantone-tibetan-red)' }}>
          <div className="adm-tablewrap">
          <table className="adm-rows">
            <thead>
              <tr>
                <th>{tr('FATTURA #')}</th>
                <th>{tr('AZIENDA')}</th>
                <th>{tr('CLIENTE')}</th>
                <th>{tr('DATA')}</th>
                <th className="num">{tr('TOTALE')}</th>
                <th className="num">%</th>
                <th className="num">{tr('LORDO')}</th>
                <th className="num">{tr('NETTO')}</th>
                <th>{tr('STATO')}</th>
                <th>{tr('AZIONI')}</th>
              </tr>
            </thead>
            <tbody>
              {filteredCommissions.map(comm => {
                const inv = comm.invoice || {};
                const isExpanded = expandedId === comm.invoice_id;
                return (
                  <React.Fragment key={comm.id}>
                    <tr
                      className={`clickable-row ${isExpanded ? 'expanded-row' : ''}`}
                      onClick={() => handleExpand(comm.invoice_id)}
                    >
                      <td style={{ whiteSpace: 'nowrap' }}><strong>{inv.invoice_number || tr('N/D')}</strong></td>
                      <td>{inv.company?.name || '-'}</td>
                      <td>{inv.client?.name || '-'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatDate(inv.invoice_date)}</td>
                      <td className="num admin-amount">{formatCurrency(inv.total_amount || 0)}</td>
                      <td className="num">{formatPercent(comm.commission_rate_percent)}</td>
                      <td className="num admin-amount">{formatCurrency(comm.gross_commission)}</td>
                      <td className="num admin-amount">{formatCurrency(comm.net_commission)}</td>
                      <td onClick={e => e.stopPropagation()}>
                        <select
                          className="admin-status-select"
                          value={comm.commission_status}
                          onChange={e => handleStatusChange(comm.invoice_id, e.target.value)}
                        >
                          {STATUSES.map(s => <option key={s.value} value={s.value}>{tr(s.label)}</option>)}
                        </select>
                      </td>
                      <td onClick={e => e.stopPropagation()}>
                        <div className="adm-icons">
                          <button className="admin-btn-icon" title={tr('Override')} onClick={() => openOverrideModal(comm)}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                          </button>
                          <button className="admin-btn-icon" title={tr('Ricalcola')} onClick={() => handleRecalculate(comm.invoice_id)}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && expandedDetail && (
                      <tr className="adm-detail-row">
                        <td colSpan={10} style={{ padding: 0 }}>
                          <div className="admin-sub-table-wrap">
                            <div style={{ marginBottom: '0.75rem' }}>
                              <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
                                {comm.manual_override ? tr('Override manuale attivo') : tr('Calcolato automaticamente')}
                                {comm.notes ? ` - ${tr('Note:')} ${comm.notes}` : ''}
                              </span>
                            </div>

                            {/* Sub-agent commissions */}
                            {expandedDetail.sub_agent_commissions && expandedDetail.sub_agent_commissions.length > 0 ? (
                              <>
                                <strong style={{ fontSize: 'var(--text-sm)', display: 'block', marginBottom: '0.5rem' }}>
                                  {tr('Provvigioni Subagenti')}
                                </strong>
                                <table className="admin-sub-table">
                                  <thead>
                                    <tr>
                                      <th>{tr('SUBAGENTE')}</th>
                                      <th className="num">{tr('TASSO %')}</th>
                                      <th>{tr('CALCOLO SU')}</th>
                                      <th className="num">{tr('IMPORTO')}</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {expandedDetail.sub_agent_commissions.map((sac: any) => (
                                      <tr key={sac.id}>
                                        <td><strong>{sac.sub_agent?.name || sac.sub_agent_id}</strong></td>
                                        <td className="num">{formatPercent(sac.rate_percent)}</td>
                                        <td>{sac.calc_on === 'gross' ? tr('Lordo') : tr('Residuo')}</td>
                                        <td className="num">{formatCurrency(sac.amount)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </>
                            ) : (
                              <p style={{ color: 'var(--color-text-tertiary)', fontSize: 'var(--text-sm)', margin: 0 }}>
                                {tr('Nessuna provvigione subagente per questa fattura.')}
                              </p>
                            )}

                            {/* Line by line detail from the company's commission scale */}
                            {expandedDetail.breakdown?.lines?.length > 0 && (
                              <>
                                <strong className="cs-breakdown-title">{tr('Provvigione riga per riga (scala provvigionale)')}</strong>
                                {expandedDetail.breakdown.country_rules?.length > 0 && (
                                  <label className="cs-extra-choice">
                                    {tr('Extra paese')}
                                    <select
                                      value={expandedDetail.country_extra || ''}
                                      onChange={e => handleCountryExtra(comm.invoice_id, e.target.value)}
                                    >
                                      <option value="">{tr('Automatico (paese del cliente)')}</option>
                                      {expandedDetail.breakdown.country_rules.map((r: any) => (
                                        <option key={r.country} value={r.country}>{tr('Applica extra {country} (+{n})', { country: r.country, n: r.extra_points })}</option>
                                      ))}
                                      <option value="skip">{tr('Nessun extra')}</option>
                                    </select>
                                  </label>
                                )}
                                <table className="admin-sub-table">
                                  <thead>
                                    <tr>
                                      <th>{tr('ARTICOLO')}</th>
                                      <th>{tr('FAMIGLIA')}</th>
                                      <th className="num">{tr('SCONTO')}</th>
                                      <th>{tr('FASCIA')}</th>
                                      <th className="num">{tr('TASSO %')}</th>
                                      <th className="num">{tr('IMPONIBILE')}</th>
                                      <th className="num">{tr('IMPORTO')}</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {expandedDetail.breakdown.lines.map((l: any) => (
                                      <tr key={l.line_id}>
                                        <td>
                                          <strong>{l.code || '-'}</strong>
                                          <div style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>{l.description}</div>
                                        </td>
                                        <td>{l.category || '-'}{l.manual_category ? ` (${tr('a mano')})` : ''}</td>
                                        <td className="num">{l.discount === null || l.discount === undefined ? tr('non noto') : formatPercent(l.discount)}</td>
                                        <td>
                                          {l.tier === null || l.tier === undefined ? tr('prezzo netto') : tr('fascia {n}', { n: l.tier })}
                                          {l.over_steps > 0 ? ` −${l.over_steps}` : ''}
                                        </td>
                                        <td className="num">
                                          {formatPercent(l.rate)}
                                          {l.extra ? <div style={{ fontSize: '0.72rem', color: 'var(--color-text-tertiary)' }}>{tr('di cui extra paese +{n}', { n: l.extra })}</div> : null}
                                        </td>
                                        <td className="num">{formatCurrency(l.line_total)}</td>
                                        <td className="num">{formatCurrency(l.amount)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {/* Override Modal */}
      {showOverride && (
        <div className="admin-modal-overlay" onClick={() => setShowOverride(false)}>
          <div className="admin-modal" onClick={e => e.stopPropagation()}>
            <h3>{tr('Override Provvigione')}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div className="admin-form-group">
                <label>{tr('Tasso % (opzionale)')}</label>
                <input type="number" step="0.1" min="0" max="100" value={overridePercent} onChange={e => setOverridePercent(e.target.value)} placeholder={tr('Nuovo tasso %')} />
              </div>
              <div className="admin-form-group">
                <label>{tr('Importo manuale (opzionale)')}</label>
                <input type="number" step="0.01" min="0" value={overrideAmount} onChange={e => setOverrideAmount(e.target.value)} placeholder={tr('Importo fisso')} />
              </div>
              <div className="admin-form-group">
                <label>{tr('Note')}</label>
                <textarea value={overrideNotes} onChange={e => setOverrideNotes(e.target.value)} placeholder={tr('Motivo override...')} />
              </div>
            </div>
            <div className="admin-modal-actions">
              <button className="pd-btn" onClick={() => setShowOverride(false)}>{tr('Annulla')}</button>
              <button className="pd-btn pd-btn-primary" onClick={handleOverrideSave} disabled={savingOverride}>
                {savingOverride ? tr('Salvataggio...') : tr('Salva Override')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CommissionInvoices;
