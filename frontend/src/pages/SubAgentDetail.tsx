import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { itNumberFormat } from '../utils/numberFormat';
import { tr } from '../i18n';

const API_BASE = import.meta.env.VITE_API_URL || '';
const authHeader = () => ({ Authorization: `Bearer ${localStorage.getItem('token')}` });

const fmtCur = (n: any) => itNumberFormat({ style: 'currency', currency: 'EUR' }).format(Number(n) || 0);
const fmtPct = (n: any) => itNumberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(Number(n) || 0) + '%';
const fmtDate = (d: any) => d ? new Date(d).toLocaleDateString('it-IT') : '–';

interface SubAgentDetailProps {
  subAgentId: string;
  subAgentName: string;
  onBack: () => void;
}

export const SubAgentDetail: React.FC<SubAgentDetailProps> = ({ subAgentId, subAgentName, onBack }) => {
  const [commissions, setCommissions] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [totals, setTotals] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [showPaidSub, setShowPaidSub] = useState(false);

  // Expense form
  const [showExpenseForm, setShowExpenseForm] = useState(false);
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expType, setExpType] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (startDate) params.start_date = startDate;
      if (endDate) params.end_date = endDate;
      const qs = new URLSearchParams(params).toString();

      const [commRes, expRes] = await Promise.all([
        axios.get(`${API_BASE}/api/commissions/sub-agents/${subAgentId}/commissions${qs ? '?' + qs : ''}`, { headers: authHeader() }),
        axios.get(`${API_BASE}/api/commissions/sub-agents/${subAgentId}/expenses`, { headers: authHeader() }),
      ]);

      if (commRes.data?.success) {
        setCommissions(commRes.data.data.commissions || []);
        setTotals(commRes.data.data.totals || {});
      }
      if (expRes.data?.success) setExpenses(expRes.data.data || []);
    } catch (e) { console.error(e); }
    setLoading(false);
  };

  useEffect(() => { loadData(); }, [subAgentId, startDate, endDate]);

  const statusColors: Record<string, string> = {
    aggiunta: '#8B7D6E',
    controllata: '#6F303A',
    fatturata: '#A9793D',
    pagata: '#7A7E3A',
    pagati_sub: '#7A7E3A',
  };

  const totalExpenses = useMemo(() =>
    expenses.reduce((sum: number, e: any) => sum + (Number(e.amount) || 0), 0), [expenses]);

  // Total allocated expenses (distributed proportionally based on commissions)
  const allocatedExpenses = useMemo(() =>
    totals.total_allocated_expense || 0, [totals.total_allocated_expense]);

  // Saldo totale = provvigioni + spese allocate (both owed to sub-agent)
  const saldoTotale = useMemo(() =>
    (totals.total_amount || 0) + allocatedExpenses, [totals.total_amount, allocatedExpenses]);

  // Filter commissions
  const filteredCommissions = useMemo(() => {
    let list = commissions;
    // Hide pagati_subagenti by default
    if (!showPaidSub) {
      list = list.filter((sac: any) => sac.invoice_commission?.commission_status !== 'pagati_subagenti');
    }
    // Status filter
    if (filterStatus) {
      list = list.filter((sac: any) => sac.invoice_commission?.commission_status === filterStatus);
    }
    // Search
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      list = list.filter((sac: any) => {
        const inv = sac.invoice_commission?.invoice;
        return (
          (inv?.invoice_number || '').toLowerCase().includes(q) ||
          (inv?.company?.name || '').toLowerCase().includes(q) ||
          (inv?.client?.name || '').toLowerCase().includes(q)
        );
      });
    }
    return list;
  }, [commissions, showPaidSub, filterStatus, searchQuery]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!expType || !expAmount) return;
    try {
      await axios.post(`${API_BASE}/api/commissions/sub-agents/${subAgentId}/expenses`,
        { expense_date: expDate, expense_type: expType, amount: Number(expAmount), notes: expNotes || null },
        { headers: authHeader() },
      );
      setShowExpenseForm(false);
      setExpType(''); setExpAmount(''); setExpNotes('');
      loadData();
    } catch (e) { console.error(e); }
  };

  const handleDeleteExpense = async (id: string) => {
    if (!confirm(tr('Eliminare questa spesa?'))) return;
    try {
      await axios.delete(`${API_BASE}/api/commissions/sub-agents/${subAgentId}/expenses/${id}`, { headers: authHeader() });
      loadData();
    } catch (e) { console.error(e); }
  };

  return (
    <div className="sub-agent-detail">
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1.5rem' }}>
        <button onClick={onBack} className="btn-secondary" style={{ padding: '0.5rem 1rem' }}>← {tr('Indietro')}</button>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 700, color: '#22211D' }}>{tr('Scheda {name}', { name: subAgentName })}</h2>
          <p style={{ margin: 0, color: '#8B7D6E', fontSize: '1rem' }}>{tr('Provvigioni, spese e riepilogo')}</p>
        </div>
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '1rem', marginBottom: '1.5rem' }}>
        <div className="admin-card" style={{ padding: '1.25rem' }}>
          <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#22211D' }}>{totals.count || 0}</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: '#8B7D6E', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{tr('Fatture')}</div>
        </div>
        <div className="admin-card" style={{ padding: '1.25rem' }}>
          <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#6F303A' }}>{fmtCur(totals.total_amount)}</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: '#8B7D6E', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{tr('Totale Provvigioni')}</div>
        </div>
        <div className="admin-card" style={{ padding: '1.25rem' }}>
          <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#AF6047' }}>{fmtCur(allocatedExpenses)}</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: '#8B7D6E', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{tr('Spese Allocate')}</div>
        </div>
        <div className="admin-card" style={{ padding: '1.25rem' }}>
          <div style={{ fontSize: '1.75rem', fontWeight: 700, color: '#6F303A' }}>{fmtCur(saldoTotale)}</div>
          <div style={{ fontSize: '0.875rem', fontWeight: 600, color: '#8B7D6E', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{tr('Saldo Totale')}</div>
        </div>
      </div>

      {/* Date filters */}
      <div className="admin-card" style={{ padding: '1rem', marginBottom: '1.5rem', display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ fontWeight: 600, color: '#666258' }}>{tr('Periodo:')}</label>
        <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={{ padding: '0.5rem', border: '1px solid #E3E0DC', borderRadius: '6px' }} />
        <span style={{ color: '#8B7D6E' }}>—</span>
        <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} style={{ padding: '0.5rem', border: '1px solid #E3E0DC', borderRadius: '6px' }} />
        {(startDate || endDate) && (
          <button onClick={() => { setStartDate(''); setEndDate(''); }} className="btn-secondary" style={{ padding: '0.375rem 0.75rem', fontSize: '0.875rem' }}>
            {tr('Cancella filtro')}
          </button>
        )}
      </div>

      {/* Search + filters */}
      <div className="admin-card" style={{ padding: '1rem', marginBottom: '1.5rem', display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="text"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder={tr('Cerca fattura, azienda, cliente...')}
          style={{ flex: '1 1 200px', padding: '0.5rem', border: '1px solid #E3E0DC', borderRadius: '6px' }}
        />
        <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
          style={{ padding: '0.5rem', border: '1px solid #E3E0DC', borderRadius: '6px' }}>
          <option value="">{tr('Tutti gli stati')}</option>
          <option value="aggiunta">{tr('Aggiunta')}</option>
          <option value="controllata">{tr('Controllata')}</option>
          <option value="fatturata">{tr('Fatturata')}</option>
          <option value="pagata">{tr('Pagata')}</option>
          <option value="pagati_subagenti">{tr('Pagati Subagenti')}</option>
        </select>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9375rem', color: '#666258' }}>
          <input type="checkbox" checked={showPaidSub} onChange={e => setShowPaidSub(e.target.checked)} />
          {tr('Mostra pagati subagenti')}
        </label>
      </div>

      {/* Status breakdown */}
      {totals.by_status && Object.keys(totals.by_status).length > 0 && (
        <div className="admin-card" style={{ padding: '1rem', marginBottom: '1.5rem' }}>
          <h3 style={{ margin: '0 0 0.75rem', fontSize: '1.125rem', fontWeight: 600 }}>{tr('Riepilogo per Stato')}</h3>
          <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
            {Object.entries(totals.by_status).map(([status, data]: [string, any]) => (
              <div key={status} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span style={{
                  padding: '0.25rem 0.75rem', borderRadius: '12px', fontSize: '0.8125rem', fontWeight: 600,
                  backgroundColor: (statusColors[status] || '#8B7D6E') + '15', color: statusColors[status] || '#8B7D6E',
                }}>
                  {tr(status.charAt(0).toUpperCase() + status.slice(1))}
                </span>
                <span style={{ fontWeight: 600, color: '#22211D' }}>{data.count}×</span>
                <span style={{ color: '#666258' }}>{fmtCur(data.total)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Commissions table */}
      <div className="admin-card" style={{ padding: '1.25rem', marginBottom: '1.5rem' }}>
        <h3 style={{ margin: '0 0 1rem', fontSize: '1.125rem', fontWeight: 600 }}>{tr('Provvigioni')} ({filteredCommissions.length}{!showPaidSub && commissions.length !== filteredCommissions.length ? ` / ${commissions.length}` : ''})</h3>
        {loading ? (
          <p style={{ color: '#8B7D6E' }}>{tr('Caricamento...')}</p>
        ) : filteredCommissions.length === 0 ? (
          <p style={{ color: '#8B7D6E' }}>{tr('Nessuna provvigione trovata per questo periodo.')}</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>{tr('Fattura')}</th>
                  <th>{tr('Azienda')}</th>
                  <th>{tr('Cliente')}</th>
                  <th>{tr('Data')}</th>
                  <th>{tr('Tasso')}</th>
                  <th>{tr('Calcolo Su')}</th>
                  <th style={{ textAlign: 'right' }}>{tr('Importo')}</th>
                  <th style={{ textAlign: 'right' }}>{tr('Spese Allocate')}</th>
                  <th>{tr('Stato')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredCommissions.map((sac: any) => {
                  const inv = sac.invoice_commission?.invoice;
                  const status = sac.invoice_commission?.commission_status || 'aggiunta';
                  return (
                    <tr key={sac.id}>
                      <td style={{ fontWeight: 600 }}>{inv?.invoice_number || '–'}</td>
                      <td>{inv?.company?.name || '–'}</td>
                      <td>{inv?.client?.name || '–'}</td>
                      <td>{fmtDate(inv?.invoice_date)}</td>
                      <td>{fmtPct(sac.rate_percent)}</td>
                      <td style={{ fontSize: '0.875rem', color: '#8B7D6E' }}>
                        {sac.calc_on === 'residual' ? tr('Residuo') : tr('Lordo')}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtCur(sac.amount)}</td>
                      <td style={{ textAlign: 'right', fontSize: '0.875rem', color: '#8B7D6E' }}>{fmtCur(sac.allocated_expense || 0)}</td>
                      <td>
                        <span style={{
                          padding: '0.2rem 0.6rem', borderRadius: '10px', fontSize: '0.75rem', fontWeight: 600,
                          backgroundColor: (statusColors[status] || '#8B7D6E') + '15', color: statusColors[status] || '#8B7D6E',
                        }}>
                          {tr(status.charAt(0).toUpperCase() + status.slice(1))}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr style={{ fontWeight: 700, borderTop: '2px solid #E3E0DC' }}>
                  <td colSpan={6}>{tr('Totale')}</td>
                  <td style={{ textAlign: 'right' }}>{fmtCur(totals.total_amount)}</td>
                  <td style={{ textAlign: 'right' }}>{fmtCur(totals.total_allocated_expense || 0)}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>

      {/* Expenses section */}
      <div className="admin-card" style={{ padding: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
          <h3 style={{ margin: 0, fontSize: '1.125rem', fontWeight: 600 }}>{tr('Spese')} ({expenses.length})</h3>
          <button onClick={() => setShowExpenseForm(!showExpenseForm)} className="btn-primary" style={{ padding: '0.5rem 1rem', fontSize: '0.875rem' }}>
            + {tr('Nuova Spesa')}
          </button>
        </div>

        {showExpenseForm && (
          <form onSubmit={handleAddExpense} style={{
            display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap',
            padding: '1rem', background: '#FBF9F4', borderRadius: '8px', marginBottom: '1rem',
          }}>
            <div className="admin-form-group" style={{ flex: '0 0 auto' }}>
              <label>{tr('Data')}</label>
              <input type="date" value={expDate} onChange={e => setExpDate(e.target.value)} required />
            </div>
            <div className="admin-form-group" style={{ flex: '1 1 150px' }}>
              <label>{tr('Tipo Spesa')}</label>
              <select value={expType} onChange={e => setExpType(e.target.value)} required>
                <option value="">{tr('Seleziona...')}</option>
                <option value="viaggio">{tr('Viaggio')}</option>
                <option value="alloggio">{tr('Alloggio')}</option>
                <option value="pasto">{tr('Pasto')}</option>
                <option value="trasporto">{tr('Trasporto')}</option>
                <option value="campionatura">{tr('Campionatura')}</option>
                <option value="altro">{tr('Altro')}</option>
              </select>
            </div>
            <div className="admin-form-group" style={{ flex: '0 0 120px' }}>
              <label>{tr('Importo (€)')}</label>
              <input type="number" step="0.01" value={expAmount} onChange={e => setExpAmount(e.target.value)} placeholder="0,00" required />
            </div>
            <div className="admin-form-group" style={{ flex: '1 1 200px' }}>
              <label>{tr('Note')}</label>
              <input type="text" value={expNotes} onChange={e => setExpNotes(e.target.value)} placeholder={tr('Note opzionali...')} />
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="submit" className="btn-primary" style={{ padding: '0.5rem 1rem' }}>{tr('Salva')}</button>
              <button type="button" onClick={() => setShowExpenseForm(false)} className="btn-secondary" style={{ padding: '0.5rem 1rem' }}>{tr('Annulla')}</button>
            </div>
          </form>
        )}

        {expenses.length === 0 ? (
          <p style={{ color: '#8B7D6E' }}>{tr('Nessuna spesa registrata.')}</p>
        ) : (
          <table className="admin-table">
            <thead>
              <tr>
                <th>{tr('Data')}</th>
                <th>{tr('Tipo')}</th>
                <th style={{ textAlign: 'right' }}>{tr('Importo')}</th>
                <th>{tr('Note')}</th>
                <th>{tr('Azioni')}</th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((exp: any) => (
                <tr key={exp.id}>
                  <td>{fmtDate(exp.expense_date)}</td>
                  <td style={{ textTransform: 'capitalize' }}>{tr(exp.expense_type)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtCur(exp.amount)}</td>
                  <td style={{ color: '#8B7D6E', fontSize: '0.875rem' }}>{exp.notes || '–'}</td>
                  <td>
                    <button onClick={() => handleDeleteExpense(exp.id)} className="btn-danger-text" style={{ padding: '0.25rem 0.5rem', fontSize: '0.8125rem' }}>
                      {tr('Elimina')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ fontWeight: 700, borderTop: '2px solid #E3E0DC' }}>
                <td colSpan={2}>{tr('Totale Spese')}</td>
                <td style={{ textAlign: 'right' }}>{fmtCur(totalExpenses)}</td>
                <td colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
        )}
      </div>
    </div>
  );
};
