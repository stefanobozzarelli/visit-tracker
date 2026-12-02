import React, { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiService } from '../services/api';
import { OrderLineItems } from '../components/OrderLineItems';
import { CustomerOrder, CustomerOrderItem, Visit, Company } from '../types';
import '../styles/ProjectDetail.css';
import '../styles/OrderForm.css';
import '../styles/restyle/FormPages.css';
import { tr } from '../i18n';

export const OrderForm: React.FC = () => {
  const navigate = useNavigate();
  const { visitId: urlVisitId, id } = useParams<{ visitId?: string; id?: string }>();
  const [searchParams] = useSearchParams();
  const supplierIdFromUrl = searchParams.get('supplierId');
  const isEditMode = !!id;
  // In edit mode, visitId comes from the loaded order; in create mode, from URL params
  const [resolvedVisitId, setResolvedVisitId] = useState<string | undefined>(urlVisitId);

  const [visit, setVisit] = useState<Visit | null>(null);
  const [order, setOrder] = useState<CustomerOrder | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);

  const [formData, setFormData] = useState({
    company_id: '',
    order_date: new Date().toISOString().split('T')[0],
    payment_method: '',
    notes: '',
    status: 'draft',
  });

  const [items, setItems] = useState<CustomerOrderItem[]>([]);

  // Load data on mount (either edit existing order or create new)
  useEffect(() => {
    const loadData = async () => {
      try {
        setIsLoading(true);

        // Load companies (always needed)
        const companiesResponse = await apiService.getCompanies();
        if (companiesResponse.success && companiesResponse.data) {
          setCompanies(companiesResponse.data);
          // Pre-select supplier from URL param, or first company as fallback
          if (!isEditMode) {
            if (supplierIdFromUrl && companiesResponse.data.some((c: Company) => c.id === supplierIdFromUrl)) {
              setFormData(prev => ({ ...prev, company_id: supplierIdFromUrl }));
            } else if (companiesResponse.data.length > 0) {
              setFormData(prev => ({ ...prev, company_id: companiesResponse.data[0].id }));
            }
          }
        }

        if (isEditMode && id) {
          // Edit mode: load existing order
          const orderResponse = await apiService.getOrderById(id);
          if (orderResponse.success && orderResponse.data) {
            const existingOrder = orderResponse.data;
            setOrder(existingOrder);
            setItems(existingOrder.items || []);

            // Pre-fill form with order data
            setFormData({
              company_id: existingOrder.supplier_id || '',
              order_date: new Date(existingOrder.order_date).toISOString().split('T')[0],
              payment_method: existingOrder.payment_method || '',
              notes: existingOrder.notes || '',
              status: existingOrder.status || 'draft',
            });

            // Set resolved visit ID from order data
            if (existingOrder.visit_id) {
              setResolvedVisitId(existingOrder.visit_id);
              const visitResponse = await apiService.getVisit(existingOrder.visit_id);
              if (visitResponse.success && visitResponse.data) {
                setVisit(visitResponse.data);
              }
            }
          } else {
            setError(tr('Ordine non trovato'));
          }
        } else if (urlVisitId) {
          // Create mode: load visit data
          const visitResponse = await apiService.getVisit(urlVisitId);
          if (visitResponse.success && visitResponse.data) {
            setVisit(visitResponse.data);
            // Pre-fill order date with visit date
            const visitDate = new Date(visitResponse.data.visit_date).toISOString().split('T')[0];
            setFormData(prev => ({ ...prev, order_date: visitDate }));
          }
        }
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setIsLoading(false);
      }
    };

    if (urlVisitId || id) {
      loadData();
    }
  }, [urlVisitId, id, isEditMode]);

  // Handle form input changes
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  // Add new order item
  const handleAddItem = async (itemData: any) => {
    if (order) {
      try {
        setIsLoading(true);
        setError(null);
        const response = await apiService.addOrderItem(order.id, itemData);
        if (response.success && response.data) {
          setItems([...items, response.data]);
          setSuccess(tr('Riga ordine aggiunta'));
          setTimeout(() => setSuccess(null), 3000);
        } else {
          setError(response.error || tr("Errore nell'aggiunta della riga ordine"));
        }
      } catch (err) {
        console.error('Error adding item:', err);
        setError((err as Error).message || tr('Errore sconosciuto'));
      } finally {
        setIsLoading(false);
      }
    } else {
      setError(tr("Devi prima creare l'ordine"));
    }
  };

  // Update order item
  const handleUpdateItem = async (itemId: string, itemData: any) => {
    if (order) {
      try {
        setIsLoading(true);
        const response = await apiService.updateOrderItem(order.id, itemId, itemData);
        if (response.success) {
          // Reload items to get updated totals
          const updatedOrder = await apiService.getOrderById(order.id);
          if (updatedOrder.success && updatedOrder.data) {
            setItems(updatedOrder.data.items || []);
            setOrder(updatedOrder.data);
            setSuccess(tr('Riga ordine aggiornata'));
            setTimeout(() => setSuccess(null), 3000);
          }
        }
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setIsLoading(false);
      }
    }
  };

  // Reorder items (called when ↑↓ is clicked)
  const handleReorderItems = async (reordered: CustomerOrderItem[]) => {
    // Update local state immediately for snappy UI
    setItems(reordered);
    if (!order) return;
    try {
      await apiService.reorderOrderItems(
        order.id,
        reordered.map((item, i) => ({ id: item.id, sort_order: i })),
      );
    } catch (err) {
      console.error('Reorder failed:', err);
    }
  };

  // Delete order item
  const handleDeleteItem = async (itemId: string) => {
    if (!window.confirm(tr('Eliminare questa riga ordine?'))) return;

    if (order) {
      try {
        setIsLoading(true);
        const response = await apiService.deleteOrderItem(order.id, itemId);
        if (response.success) {
          setItems(items.filter(i => i.id !== itemId));
          setSuccess(tr('Riga ordine eliminata'));
          setTimeout(() => setSuccess(null), 3000);
        }
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setIsLoading(false);
      }
    }
  };

  // Create or update order
  const handleSaveOrder = async () => {
    try {
      setIsLoading(true);
      setError(null);

      const activeVisitId = resolvedVisitId || urlVisitId;

      if (!formData.order_date || !formData.company_id) {
        setError(tr('Compila i campi obbligatori: Fornitore e Data'));
        return;
      }

      const selectedCompany = companies.find(c => c.id === formData.company_id);
      if (!selectedCompany) {
        setError(tr('Fornitore selezionato non valido'));
        return;
      }

      if (order) {
        // Update existing order
        const response = await apiService.updateOrder(order.id, {
          order_date: formData.order_date,
          payment_method: formData.payment_method,
          notes: formData.notes,
          status: formData.status,
        });
        if (response.success) {
          setSuccess(tr('Ordine aggiornato con successo'));
          setTimeout(() => {
            navigate(activeVisitId ? `/visits/${activeVisitId}` : '/orders');
          }, 1500);
        }
      } else {
        // Create new order - visitId required
        if (!activeVisitId) {
          setError(tr('Incontro non trovato'));
          return;
        }
        const response = await apiService.createOrder({
          visit_id: activeVisitId,
          supplier_id: selectedCompany.id,
          supplier_name: selectedCompany.name,
          client_id: visit!.client_id,
          client_name: visit!.client!.name,
          order_date: formData.order_date,
          payment_method: formData.payment_method,
          notes: formData.notes || undefined,
        });

        if (response.success && response.data) {
          setOrder(response.data);
          setItems(response.data.items || []);
          setSuccess(tr('Ordine creato con successo'));
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  };

  // Delete order
  const handleDeleteOrder = async () => {
    if (!window.confirm(tr("Eliminare questo ordine? L'azione non può essere annullata."))) return;

    try {
      setIsLoading(true);
      if (order) {
        const response = await apiService.deleteOrder(order.id);
        if (response.success) {
          setSuccess(tr('Ordine eliminato'));
          setTimeout(() => {
            navigate(resolvedVisitId ? `/visits/${resolvedVisitId}` : '/visits');
          }, 1500);
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsLoading(false);
    }
  };

  // Export handlers
  const handleExportPdf = async () => {
    try {
      setIsLoading(true);
      if (order) {
        const blob = await apiService.exportOrderPdf(order.id);
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `order_${order.id.substring(0, 8)}.pdf`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);
        setSuccess(tr('PDF scaricato con successo'));
        setTimeout(() => setSuccess(null), 2000);
      }
    } catch (err) {
      setError(tr('Errore nel download del PDF'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      setIsLoading(true);
      if (order) {
        const blob = await apiService.exportOrderExcel(order.id);
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `order_${order.id.substring(0, 8)}.xlsx`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);
        setSuccess(tr('Excel scaricato con successo'));
        setTimeout(() => setSuccess(null), 2000);
      }
    } catch (err) {
      setError(tr("Errore nel download dell'Excel"));
    } finally {
      setIsLoading(false);
    }
  };

  const totalAmount = items.reduce((sum, item) => sum + item.total_line, 0);

  if (!visit && urlVisitId) {
    return <div className="pd-page fp-page order-form-page"><div className="order-loading">{tr('Caricamento...')}</div></div>;
  }

  return (
    <div className="pd-page fp-page order-form-page">
        <button onClick={() => navigate(resolvedVisitId ? `/visits/${resolvedVisitId}` : '/visits')} className="pd-back">← {tr('Indietro')}</button>

        <header className="pd-hero fp-hero">
          <div className="pd-hero-main">
            <div className="pd-hero-chips">
              <span className="pd-chip pd-chip-soft">{tr('Ordine cliente')}</span>
              {visit?.client?.name && <span className="pd-chip">{visit.client.name}</span>}
            </div>
            <h1 className="pd-title">{order ? tr('Modifica ordine cliente') : tr('Crea ordine cliente')}</h1>
            <p className="pd-subtitle">{order ? tr('Testata e righe dell\'ordine') : tr('Compila la testata, poi aggiungi le righe dopo il salvataggio')}</p>
          </div>
        </header>

        {error && <div className="fp-alert fp-alert-error">{error}</div>}
        {success && <div className="fp-alert fp-alert-success">{success}</div>}

        <div className="fp-stack">
        <section className="pd-card" style={{ '--pd-accent': '#6F303A' } as React.CSSProperties}>
          <h3 className="pd-card-title"><span className="pd-card-icon" aria-hidden>◆</span>{tr('Testata ordine')}</h3>

          <div className="testata-grid">
            <div className="testata-field">
              <label>{tr('Fornitore')} *</label>
              <select
                name="company_id"
                value={formData.company_id}
                onChange={handleChange}
                disabled={isLoading || order !== null}
              >
                <option value="">-- {tr('Seleziona')} --</option>
                {companies.map(company => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="testata-field">
              <label>{tr('Cliente')}</label>
              <input type="text" value={visit?.client?.name || ''} disabled />
            </div>

            <div className="testata-field">
              <label>{tr('Data ordine')} *</label>
              <input
                type="date"
                name="order_date"
                value={formData.order_date}
                onChange={handleChange}
                disabled={isLoading}
              />
            </div>

            <div className="testata-field">
              <label>{tr('Pagamento')}</label>
              <input
                type="text"
                name="payment_method"
                value={formData.payment_method}
                onChange={handleChange}
                placeholder={tr('Es: bonifico, contanti, carta, ecc.')}
                disabled={isLoading}
              />
            </div>

            <div className="testata-field full-width">
              <label>{tr('Note')}</label>
              <textarea
                name="notes"
                value={formData.notes}
                onChange={handleChange}
                placeholder={tr('Note aggiuntive...')}
                disabled={isLoading}
              />
            </div>

            {order && (
              <div className="testata-field">
                <label>{tr('Stato')}</label>
                <select
                  name="status"
                  value={formData.status}
                  onChange={handleChange}
                  disabled={isLoading}
                >
                  <option value="draft">{tr('Bozza')}</option>
                  <option value="confirmed">{tr('Confermato')}</option>
                  <option value="shipped">{tr('Spedito')}</option>
                </select>
              </div>
            )}
          </div>
        </section>

        {order && (
          <section className="pd-card order-lines-card" style={{ '--pd-accent': '#AF6047' } as React.CSSProperties}>
          <OrderLineItems
            items={items}
            orderId={order.id}
            isEditable={!isLoading}
            onAddItem={handleAddItem}
            onUpdateItem={handleUpdateItem}
            onDeleteItem={handleDeleteItem}
            onReorderItems={handleReorderItems}
          />
          </section>
        )}
        </div>

        <div className="fp-actions">
          {order && (
            <>
              <button
                onClick={handleExportPdf}
                disabled={isLoading}
                className="pd-btn"
                title={tr("Scarica l'ordine in PDF")}
              >
                PDF
              </button>

              <button
                onClick={handleExportExcel}
                disabled={isLoading}
                className="pd-btn"
                title={tr("Scarica l'ordine in Excel")}
              >
                Excel
              </button>

              <button
                onClick={handleDeleteOrder}
                disabled={isLoading}
                className="pd-btn fp-btn-danger"
              >
                {tr('Elimina ordine')}
              </button>
              <span className="fp-actions-spacer" />
            </>
          )}

          <button
            onClick={() => navigate(resolvedVisitId ? `/visits/${resolvedVisitId}` : '/visits')}
            disabled={isLoading}
            className="pd-btn"
          >
            {tr('Annulla')}
          </button>
          <button
            onClick={handleSaveOrder}
            disabled={isLoading}
            className="pd-btn pd-btn-primary"
          >
            {isLoading ? tr('Salvataggio...') : order ? tr('Aggiorna ordine') : tr('Crea ordine')}
          </button>
        </div>
    </div>
  );
};
