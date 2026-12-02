import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { apiService } from '../services/api';
import { openSignedLink } from '../utils/openSignedLink';
import { Client, Company } from '../types';
import { encodeMetadata, VisitMetadata, decodeMetadata } from '../utils/visitMetadata';
import { compressImages } from '../utils/compressImage';
import '../styles/CrudPages.css';
import '../styles/VisitForms.css';
import { MeetingTypeChoice, VisitStatusChoice } from '../components/VisitChoices';
import { tr } from '../i18n';

export const NewVisit: React.FC = () => {
  const navigate = useNavigate();
  const { id: editId } = useParams<{ id: string }>();
  const location = useLocation();
  const { user } = useAuth();
  const isEditMode = !!editId;

  // Pre-fill from URL params (e.g. from + Visita button in trip)
  const prefillParams = useMemo(() => {
    const p = new URLSearchParams(location.search);
    return { client: p.get('client') || '', date: p.get('date') || '', returnTo: p.get('returnTo') || '', trip: p.get('trip') || '' };
  }, [location.search]);
  const [clients, setClients] = useState<Client[]>([]);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin';
  const [userAreaCountries, setUserAreaCountries] = useState<string[]>([]);

  const [showNewClientForm, setShowNewClientForm] = useState(false);
  const [newClientData, setNewClientData] = useState({ name: '', country: '' });
  const [isAddingNewCountry, setIsAddingNewCountry] = useState(false);
  const [newCountryInput, setNewCountryInput] = useState('');

  const [showNewCompanyForm, setShowNewCompanyForm] = useState(false);
  const [newCompanyData, setNewCompanyData] = useState({ name: '', country: '', industry: '' });

  const [formData, setFormData] = useState({
    clientId: '',
    visitDate: '',
    status: 'scheduled',
    meeting_type: 'in_person',
    preparation: '',
    participants: '',
    tripId: '',
    projectId: '',
    reports: [{ companyId: '', section: '', content: '' }],
  });
  // Trip the meeting belongs to and optional project of the client
  const [trips, setTrips] = useState<any[]>([]);
  const [clientProjects, setClientProjects] = useState<any[]>([]);
  useEffect(() => {
    apiService.getTrips().then(r => setTrips(Array.isArray(r.data) ? r.data : [])).catch(() => {});
  }, []);
  useEffect(() => {
    if (prefillParams.trip && !isEditMode) setFormData(prev => ({ ...prev, tripId: prefillParams.trip }));
  }, [prefillParams.trip, isEditMode]);
  useEffect(() => {
    if (!formData.clientId) { setClientProjects([]); return; }
    apiService.getProjects({ client_id: formData.clientId })
      .then(r => setClientProjects(Array.isArray(r.data) ? r.data : []))
      .catch(() => setClientProjects([]));
  }, [formData.clientId]);

  // Client search filter (for the client select)
  const [clientSearch, setClientSearch] = useState('');

  const [metadata, setMetadata] = useState<VisitMetadata>({
    location: '',
    purpose: '',
    outcome: '',
    followUpRequired: false,
    nextAction: '',
  });

  const [pendingDirectFiles, setPendingDirectFiles] = useState<File[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const directFileInputRef = useRef<HTMLInputElement>(null);
  // Already-uploaded visit-level attachments (edit mode)
  const [existingDirectAttachments, setExistingDirectAttachments] = useState<any[]>([]);
  const [deletingDirectAttId, setDeletingDirectAttId] = useState<string | null>(null);

  // Inline tasks to create with the visit
  const [tasks, setTasks] = useState<{ title: string; companyId: string; dueDate: string; assignedToUserId: string; files: File[] }[]>([]);

  // Edit mode: track existing reports, orders, and deletions
  const [existingReports, setExistingReports] = useState<{ id: string; companyId: string; section: string; content: string; status: string }[]>([]);
  const [existingOrders, setExistingOrders] = useState<any[]>([]);
  const [deletedReportIds, setDeletedReportIds] = useState<Set<string>>(new Set());
  const [originalVisitData, setOriginalVisitData] = useState<any>(null);

  // Order management state
  const [newOrders, setNewOrders] = useState<{ supplier_id: string; supplier_name: string; order_date: string; payment_method: string; notes: string; status: 'draft' | 'confirmed' | 'completed' }[]>([]);
  const [deletedOrderIds, setDeletedOrderIds] = useState<Set<string>>(new Set());
  const [editingOrderIdx, setEditingOrderIdx] = useState<number | null>(null);

  // Report-level attachments: map from report index to files
  const [reportAttachments, setReportAttachments] = useState<{ [reportIdx: number]: File[] }>({});

  // Tasks loaded for the visit (edit mode)
  const [allTasks, setAllTasks] = useState<any[]>([]);

  useEffect(() => {
    loadData();
    if (isEditMode && editId) {
      loadVisitForEdit(editId);
    }
  }, [editId, isEditMode]);

  // Countries for the new-client dropdown:
  // - sales_rep: their assigned countries (from userAreaCountries), sorted
  // - admin/manager: all countries from existing clients + assigned countries
  const countries = useMemo(() => {
    const countrySet = new Set<string>();
    // Always include the user's assigned countries
    for (const c of userAreaCountries) countrySet.add(c);
    // Admin/manager also see all countries already present in client list
    if (isAdmin || user?.role === 'manager') {
      for (const c of clients.map((cl: any) => cl.country).filter(Boolean)) countrySet.add(c);
    }
    // Always include a country that was manually typed (so it stays in the select)
    if (newClientData.country && !countrySet.has(newClientData.country)) {
      countrySet.add(newClientData.country);
    }
    return Array.from(countrySet).sort();
  }, [userAreaCountries, clients, newClientData.country, isAdmin, user?.role]);

  const loadData = async () => {
    try {
      setIsLoading(true);

      // Load clients and companies independently - one failure should NOT affect the other
      try {
        const clientsRes = await apiService.getClients();
        if (clientsRes.success && clientsRes.data) {
          const sortedClients = clientsRes.data.sort((a: any, b: any) =>
            (a.name || '').localeCompare(b.name || '')
          );
          setClients(sortedClients);

          // Auto-fill client and date from URL params (from + Visita in trip)
          if (!isEditMode && prefillParams.client) {
            const needle = prefillParams.client.toLowerCase();
            // 1. Exact match
            let match = sortedClients.find((c: any) => c.name.toLowerCase() === needle);
            // 2. One contains the other (handles "Hafary" ↔ "Hafary Gallery" etc.)
            if (!match) match = sortedClients.find((c: any) =>
              c.name.toLowerCase().includes(needle) || needle.includes(c.name.toLowerCase())
            );
            // 3. Any word of the needle appears in the client name
            if (!match) {
              const words = needle.split(/\s+/).filter(w => w.length > 2);
              match = sortedClients.find((c: any) =>
                words.some(w => c.name.toLowerCase().includes(w))
              );
            }
            setFormData(prev => ({
              ...prev,
              clientId: match ? match.id : prev.clientId,
              visitDate: prefillParams.date || prev.visitDate,
            }));
          }
          // Date alone (e.g. "+ Incontro" from a trip)
          else if (!isEditMode && prefillParams.date) {
            setFormData(prev => ({ ...prev, visitDate: prev.visitDate || prefillParams.date }));
          }
        }
      } catch (err) {
        console.warn('[NewVisit] Failed to load clients:', err);
      }

      try {
        const companiesRes = await apiService.getCompanies();
        if (companiesRes.success && companiesRes.data) {
          const sortedCompanies = companiesRes.data.sort((a: any, b: any) =>
            (a.name || '').localeCompare(b.name || '')
          );
          setCompanies(sortedCompanies);
        }
      } catch (err) {
        console.warn('[NewVisit] Failed to load companies:', err);
      }

      // Load user's assigned countries (for the new-client country dropdown)
      try {
        const areasRes = await apiService.getMyAreas();
        if (areasRes.success && areasRes.data?.countries) {
          setUserAreaCountries(areasRes.data.countries);
        }
      } catch (err) {
        console.warn('[NewVisit] Failed to load user areas:', err);
      }

      try {
        const usersRes = await apiService.getUsers();
        if (usersRes.success && usersRes.data) {
          const sortedUsers = usersRes.data.sort((a: any, b: any) =>
            (a.name || '').localeCompare(b.name || '')
          );
          setUsers(sortedUsers);
        }
      } catch (err) {
        console.warn('[NewVisit] Failed to load users:', err);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const loadVisitForEdit = async (visitId: string) => {
    try {
      const res = await apiService.getVisit(visitId);
      if (res.success && res.data) {
        const visit = res.data;
        const metadata = decodeMetadata(visit.reports || []);

        // Separate existing reports from new ones
        const existingReportsList = (visit.reports || [])
          .filter((r: any) => !r.section.startsWith('__metadata'))
          .map((r: any) => ({
            id: r.id,
            companyId: r.company_id,
            section: r.section,
            content: r.content,
            status: r.status,
            attachments: r.attachments || [],
          }));

        setExistingReports(existingReportsList);
        setExistingDirectAttachments(Array.isArray(visit.direct_attachments) ? visit.direct_attachments : []);
        setOriginalVisitData({
          clientId: visit.client_id,
          visitDate: visit.visit_date,
          status: visit.status,
          preparation: visit.preparation,
        });

        setFormData({
          clientId: visit.client_id,
          visitDate: visit.visit_date ? visit.visit_date.split('T')[0] : '',
          status: visit.status || 'scheduled',
          meeting_type: visit.meeting_type || 'in_person',
          preparation: visit.preparation || '',
          participants: visit.participants || '',
          tripId: visit.trip_id || '',
          projectId: visit.project_id || '',
          reports: existingReportsList.map(r => ({
            companyId: r.companyId,
            section: r.section,
            content: r.content,
          })),
        });

        setMetadata({
          location: metadata?.location || '',
          purpose: metadata?.purpose || '',
          outcome: metadata?.outcome || '',
          followUpRequired: metadata?.followUpRequired || false,
          nextAction: metadata?.nextAction || '',
        });

        // Load customer orders
        try {
          const ordersRes = await apiService.getOrdersByVisit(visitId);
          if (ordersRes.success && ordersRes.data) {
            setExistingOrders(Array.isArray(ordersRes.data) ? ordersRes.data : []);
          }
        } catch (orderErr) {
          console.warn('[NewVisit] Failed to load orders:', orderErr);
        }

        // Load tasks for this visit only
        try {
          const visit = res.data;
          const todosRes = await apiService.getTodos({ clientId: visit.client_id });
          if (todosRes.success && todosRes.data) {
            const all = Array.isArray(todosRes.data) ? todosRes.data : [];
            const reportIds = new Set((visit.reports || []).map((r: any) => r.id));
            // Only include tasks that belong to a report of THIS visit, or directly to this visit
            const reportTasks = all.filter((t: any) => t.visit_report_id && reportIds.has(t.visit_report_id));
            const generalTasks = all.filter((t: any) => !t.visit_report_id && t.visit_id === visitId);
            setAllTasks([...reportTasks, ...generalTasks]);
          }
        } catch (taskErr) {
          console.warn('[NewVisit] Failed to load tasks:', taskErr);
        }
      }
    } catch (err) {
      setError(tr('Errore nel caricamento dell\'incontro'));
      console.warn('[NewVisit] Failed to load visit:', err);
    }
  };

  const handleAddReport = () => {
    setFormData({
      ...formData,
      reports: [...formData.reports, { companyId: '', section: '', content: '' }],
    });
  };

  const handleRemoveReport = (index: number) => {
    const existingReport = existingReports[index];

    // If this is an existing report, mark it for deletion
    if (existingReport?.id) {
      setDeletedReportIds(prev => new Set([...prev, existingReport.id]));
    }

    // Remove from form display
    setFormData({
      ...formData,
      reports: formData.reports.filter((_, i) => i !== index),
    });
    setExistingReports(prev => prev.filter((_, i) => i !== index));
  };

  const handleReportChange = (index: number, field: string, value: string) => {
    const newReports = [...formData.reports];
    newReports[index] = { ...newReports[index], [field]: value };
    setFormData({ ...formData, reports: newReports });

    // Also update existingReports if editing an existing report
    if (existingReports[index]?.id) {
      const updatedExisting = [...existingReports];
      updatedExisting[index] = { ...updatedExisting[index], [field]: value };
      setExistingReports(updatedExisting);
    }
  };

  // Order management functions
  const handleAddOrder = (companyId?: string) => {
    const company = companyId ? companies.find(c => c.id === companyId) : undefined;
    const newOrderIdx = newOrders.length;
    setNewOrders([
      ...newOrders,
      {
        supplier_id: companyId || '',
        supplier_name: company?.name || '',
        order_date: new Date().toISOString().split('T')[0],
        payment_method: 'transfer',
        notes: '',
        status: 'draft' as const,
      },
    ]);
    setEditingOrderIdx(newOrderIdx);
  };

  const handleRemoveNewOrder = (index: number) => {
    setNewOrders(prev => prev.filter((_, i) => i !== index));
    if (editingOrderIdx === index) {
      setEditingOrderIdx(null);
    }
  };

  const handleRemoveExistingOrder = (orderId: string) => {
    setDeletedOrderIds(prev => new Set([...prev, orderId]));
    setExistingOrders(prev => prev.filter(o => o.id !== orderId));
  };

  const handleOrderChange = (isNew: boolean, index: number, field: string, value: string) => {
    if (isNew) {
      const updatedOrders = [...newOrders];
      updatedOrders[index] = { ...updatedOrders[index], [field]: value };
      setNewOrders(updatedOrders);
    }
  };

  // Report attachment functions
  const handleReportAttachmentSelect = async (reportIdx: number, files: FileList | null) => {
    if (!files) return;
    const compressed = await compressImages(Array.from(files));
    setReportAttachments(prev => ({
      ...prev,
      [reportIdx]: [...(prev[reportIdx] || []), ...compressed],
    }));
  };

  const handleRemoveReportAttachment = (reportIdx: number, fileIdx: number) => {
    setReportAttachments(prev => ({
      ...prev,
      [reportIdx]: (prev[reportIdx] || []).filter((_, i) => i !== fileIdx),
    }));
  };

  // Task and order helpers - match to reports
  const getTasksForReport = (reportId: string) => allTasks.filter(t => t.visit_report_id === reportId);
  const visitLevelTasks = allTasks.filter(t => !t.visit_report_id);
  const getOrdersForReport = (companyId: string) => existingOrders.filter(o => o.supplier_id === companyId);
  const getNewOrdersForReport = (companyId: string) => newOrders.filter(o => o.supplier_id === companyId);
  const handleTaskNavigate = (taskId: string) => {
    navigate(`/tasks?highlight=${taskId}`);
  };

  const handleCreateClient = async () => {
    if (!newClientData.name || !newClientData.country) {
      setError(tr('Inserisci nome e paese del cliente'));
      return;
    }

    try {
      const response = await apiService.createClient(newClientData.name, newClientData.country);
      if (response.success) {
        const updatedClients = [...clients, response.data].sort((a, b) => a.name.localeCompare(b.name));
        setClients(updatedClients);
        setFormData({ ...formData, clientId: response.data.id });
        setShowNewClientForm(false);
        setNewClientData({ name: '', country: '' });
        setSuccess(tr('Cliente creato correttamente'));
      }
    } catch (err) {
      setError(tr('Errore nella creazione del cliente'));
    }
  };

  const handleCreateCompany = async () => {
    if (!newCompanyData.name || !newCompanyData.country) {
      setError(tr('Inserisci nome e paese del fornitore'));
      return;
    }

    try {
      const response = await apiService.createCompany(newCompanyData.name, newCompanyData.country, newCompanyData.industry);
      if (response.success) {
        const updatedCompanies = [...companies, response.data].sort((a, b) => a.name.localeCompare(b.name));
        setCompanies(updatedCompanies);
        // Auto-select in first report
        if (formData.reports.length > 0) {
          const newReports = [...formData.reports];
          newReports[0].companyId = response.data.id;
          setFormData({ ...formData, reports: newReports });
        }
        setShowNewCompanyForm(false);
        setNewCompanyData({ name: '', country: '', industry: '' });
        setSuccess(tr('Fornitore creato correttamente'));
      }
    } catch (err) {
      setError(tr('Errore nella creazione del fornitore'));
    }
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const handleDirectFileSelect = async (files: FileList | null) => {
    if (!files) return;
    const compressed = await compressImages(Array.from(files));
    setPendingDirectFiles(prev => [...prev, ...compressed]);
    if (directFileInputRef.current) directFileInputRef.current.value = '';
  };

  const openDirectAttachment = async (att: any) => {
    if (!editId) return;
    try {
      const res = await apiService.downloadVisitDirectAttachment(editId, att.id);
      const url = (res as any)?.data?.url || (res as any)?.url;
      if (url) {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        alert(tr('URL non disponibile per questo allegato'));
      }
    } catch (e: any) {
      alert(tr('Errore apertura allegato: {msg}', { msg: e?.message || tr('sconosciuto') }));
    }
  };

  const handleDeleteExistingDirectAttachment = async (att: any) => {
    if (!editId) return;
    if (!window.confirm(tr('Eliminare l\'allegato "{name}"?', { name: att.filename }))) return;
    setDeletingDirectAttId(att.id);
    try {
      await apiService.deleteVisitDirectAttachment(editId, att.id);
      setExistingDirectAttachments(prev => prev.filter(a => a.id !== att.id));
    } catch (e: any) {
      alert(tr('Errore eliminazione: {msg}', { msg: e?.message || tr('sconosciuto') }));
    } finally {
      setDeletingDirectAttId(null);
    }
  };

  const handleRemovePendingDirectFile = (index: number) => {
    setPendingDirectFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    const errors: string[] = [];

    try {
      let visitId = editId;

      if (isEditMode && editId) {
        // UPDATE EXISTING VISIT MODE

        // 1. Update core visit fields (status, preparation)
        try {
          const updateRes = await apiService.updateVisit(editId, {
            status: formData.status,
            preparation: formData.preparation || undefined,
            meeting_type: formData.meeting_type,
            participants: formData.participants || undefined,
            trip_id: formData.tripId || null,
            project_id: formData.projectId || null,
          });
          if (!updateRes.success) {
            errors.push(tr('Impossibile aggiornare le informazioni dell\'incontro'));
          }
        } catch (err) {
          console.error('Failed to update visit:', err);
          errors.push(tr('Errore nell\'aggiornamento delle informazioni dell\'incontro'));
        }

        // 2. Update metadata if changed
        const metaReport = encodeMetadata(metadata);
        if (metaReport && formData.reports[0]?.companyId) {
          try {
            // Find and update metadata report, or create if doesn't exist
            await apiService.addVisitReport(editId, formData.reports[0].companyId, metaReport.section, metaReport.content);
          } catch (err) {
            console.error('Failed to update metadata:', err);
          }
        }

        // 3a. Delete removed reports
        for (const reportId of deletedReportIds) {
          try {
            await apiService.deleteVisitReport(editId, reportId);
          } catch (err) {
            console.error('Failed to delete report:', err);
            errors.push(tr('Impossibile eliminare il report {id}', { id: reportId }));
          }
        }

        // 3b. Update remaining existing reports
        for (const report of existingReports) {
          if (!report.id) continue;
          try {
            await apiService.updateVisitReport(editId, report.id, {
              company_id: report.companyId,
              section: report.section,
              content: report.content,
            });
          } catch (err) {
            console.error('Failed to update report:', err);
            errors.push(tr('Impossibile aggiornare il report per {id}', { id: report.companyId }));
          }
        }

        // 4. Create new reports (ones without ID) and track their IDs for file uploads
        const newReportIds: { [formIdx: number]: string } = {};
        const newReportsToCreate = formData.reports.filter((r, idx) => !existingReports[idx]?.id && r.companyId && r.section);
        for (let idx = 0; idx < formData.reports.length; idx++) {
          if (!existingReports[idx]?.id && formData.reports[idx].companyId && formData.reports[idx].section) {
            const report = formData.reports[idx];
            try {
              const res = await apiService.addVisitReport(editId, report.companyId, report.section, report.content);
              if (res.success && res.data?.id) {
                newReportIds[idx] = res.data.id;
              }
            } catch (err) {
              console.error('Failed to create report:', err);
              errors.push(tr('Impossibile creare il nuovo report'));
            }
          }
        }

        // 5. Delete orders marked for deletion
        for (const orderId of deletedOrderIds) {
          try {
            await apiService.deleteOrder(orderId);
          } catch (err) {
            console.error('Failed to delete order:', err);
            errors.push(tr('Impossibile eliminare uno o più ordini'));
          }
        }
        setDeletedOrderIds(new Set());

        // 6. Create new orders
        const selectedClient = clients.find(c => c.id === formData.clientId);
        for (const order of newOrders) {
          if (order.supplier_id) {
            try {
              await apiService.createOrder({
                visit_id: editId,
                supplier_id: order.supplier_id,
                supplier_name: order.supplier_name,
                client_id: formData.clientId,
                client_name: selectedClient?.name || '',
                order_date: order.order_date,
                payment_method: order.payment_method,
                notes: order.notes,
              });
            } catch (err) {
              console.error('Failed to create order:', err);
              errors.push(tr('Impossibile creare uno o più ordini'));
            }
          }
        }
        setNewOrders([]);

        // 7. Upload report attachments for all reports (both existing and newly created)
        const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api';
        for (let idx = 0; idx < formData.reports.length; idx++) {
          const reportId = newReportIds[idx] || existingReports[idx]?.id;
          const files = reportAttachments[idx] || [];

          if (reportId && files.length > 0) {
            for (const file of files) {
              try {
                const formDataObj = new FormData();
                formDataObj.append('file', file);
                const uploadUrl = `${baseUrl}/visits/${editId}/reports/${reportId}/upload`;
                const uploadResponse = await fetch(uploadUrl, {
                  method: 'POST',
                  body: formDataObj,
                  headers: {
                    Authorization: `Bearer ${localStorage.getItem('token')}`,
                  },
                });

                if (!uploadResponse.ok) {
                  const errorData = await uploadResponse.json();
                  errors.push(tr('Impossibile caricare il file: {name}', { name: file.name }));
                }
              } catch (err) {
                console.error('Failed to upload report attachment:', err);
                errors.push(tr('Impossibile caricare il file: {name}', { name: file.name }));
              }
            }
          }
        }
        setReportAttachments({});
      } else {
        // CREATE NEW VISIT MODE

        const reports = formData.reports.map((r) => ({
          company_id: r.companyId,
          section: r.section,
          content: r.content,
        }));

        // Add metadata as hidden report if any fields are filled
        const metaReport = encodeMetadata(metadata);
        if (metaReport && formData.reports[0]?.companyId) {
          reports.push({
            company_id: formData.reports[0].companyId,
            section: metaReport.section,
            content: metaReport.content,
          });
        }

        const response = await apiService.createVisit(formData.clientId, formData.visitDate, reports, {
          status: formData.status,
          preparation: formData.preparation || undefined,
          meeting_type: formData.meeting_type,
          participants: formData.participants || undefined,
          trip_id: formData.tripId || undefined,
          project_id: formData.projectId || undefined,
        });
        if (!response.success) {
          throw new Error(tr('Errore nella creazione dell\'incontro'));
        }
        visitId = response.data?.id;
      }

      // Upload pending direct files (works for both create and edit)
      if (pendingDirectFiles.length > 0 && visitId) {
        for (const file of pendingDirectFiles) {
          try {
            await apiService.uploadVisitDirectAttachment(visitId, file);
          } catch {
            console.error('Failed to upload direct attachment:', file.name);
            errors.push(tr('Impossibile caricare il file: {name}', { name: file.name }));
          }
        }
      }

      // Create inline tasks if any (both create and edit modes)
      if (tasks.length > 0) {
        for (const task of tasks) {
          if (task.title.trim()) {
            try {
              const todoRes = await apiService.createTodo(
                task.title,
                formData.clientId,
                task.companyId || formData.reports[0]?.companyId || '',
                task.assignedToUserId || user?.id || '',
                task.dueDate || undefined,
              );
              // Upload task attachments if any
              if (todoRes.success && todoRes.data?.id && task.files?.length > 0) {
                for (const file of task.files) {
                  try {
                    await apiService.uploadTodoAttachment(todoRes.data.id, file);
                  } catch { /* non-blocking */ }
                }
              }
            } catch { /* non-blocking */ }
          }
        }
      }

      // Show errors if any, but still navigate if visitId exists
      if (errors.length > 0) {
        setError(errors.join('; '));
      }

      if (visitId) {
        navigate(`/visits/${visitId}`);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) return <p>{tr('Caricamento...')}</p>;

  return (
    <div className="crud-page vx-page">
      <button type="button" onClick={() => navigate(prefillParams.returnTo || '/visits')} className="vx-back">
        ← {prefillParams.trip ? tr('Torna al viaggio') : prefillParams.returnTo ? tr('Torna al cliente') : tr('Torna agli incontri con i clienti')}
      </button>
      <div className="vx-head">
        <h1>{isEditMode ? tr('Modifica incontro') : tr('Registra incontro')}</h1>
      </div>

      {error && <div className="error-message">{error}</div>}
      {success && <div className="success-message">{success}</div>}

      <div>
        <form onSubmit={handleSubmit}>
          <div className="vx-card">
          <div className="form-group">
            <label>{tr('Cliente')} *</label>
            {!isEditMode && (
              <input
                type="text"
                placeholder={tr('🔍 Cerca cliente...')}
                value={clientSearch}
                onChange={(e) => setClientSearch(e.target.value)}
                style={{ marginBottom: '8px', width: '100%' }}
              />
            )}
            <div style={{ display: 'flex', gap: '10px', marginBottom: '10px', alignItems: 'center' }}>
              <select
                value={formData.clientId}
                onChange={(e) => setFormData({ ...formData, clientId: e.target.value })}
                disabled={isEditMode}
                required
                style={{ flex: '1 1 auto', minWidth: 0, width: 'auto' }}
              >
                <option value="">{tr('Seleziona un cliente')}</option>
                {clients
                  .filter((client) => {
                    const q = clientSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      client.name.toLowerCase().includes(q) ||
                      (client.country || '').toLowerCase().includes(q)
                    );
                  })
                  .map((client) => (
                    <option key={client.id} value={client.id}>
                      {client.name} ({client.country})
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={() => setShowNewClientForm(!showNewClientForm)}
                disabled={isEditMode}
                className="vx-ghost"
              >
                {tr('+ Nuovo cliente')}
              </button>
            </div>

            {showNewClientForm && (
              <div style={{ padding: '18px', backgroundColor: 'var(--color-bg-tertiary)', borderRadius: '12px', marginBottom: '10px' }}>
                <div className="form-group">
                  <label>{tr('Nome cliente')}</label>
                  <input
                    type="text"
                    placeholder={tr('Nome')}
                    value={newClientData.name}
                    onChange={(e) => setNewClientData({ ...newClientData, name: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>{tr('Paese')}</label>
                  {isAddingNewCountry ? (
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <input
                        type="text"
                        placeholder={tr('Nome del nuovo paese...')}
                        value={newCountryInput}
                        onChange={(e) => setNewCountryInput(e.target.value)}
                        autoFocus
                        style={{ flex: 1 }}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (newCountryInput.trim()) {
                            setNewClientData({ ...newClientData, country: newCountryInput.trim() });
                            setIsAddingNewCountry(false);
                            setNewCountryInput('');
                          }
                        }}
                        style={{ padding: '8px 16px', backgroundColor: '#6f303a', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                      >
                        OK
                      </button>
                      <button
                        type="button"
                        onClick={() => { setIsAddingNewCountry(false); setNewCountryInput(''); }}
                        style={{ padding: '8px 12px', backgroundColor: '#ccc', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <select
                      value={newClientData.country}
                      onChange={(e) => {
                        if (e.target.value === '__add_new__') {
                          setIsAddingNewCountry(true);
                        } else {
                          setNewClientData({ ...newClientData, country: e.target.value });
                        }
                      }}
                    >
                      <option value="">{tr('Seleziona paese...')}</option>
                      {countries.map(c => <option key={c} value={c}>{c}</option>)}
                      <option value="__add_new__">{tr('+ Aggiungi nuovo paese...')}</option>
                    </select>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button type="button" onClick={handleCreateClient} className="btn-primary" style={{ flex: 1 }}>
                    {tr('Crea cliente')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewClientForm(false);
                      setNewClientData({ name: '', country: '' });
                    }}
                    className="btn-secondary"
                    style={{ flex: 1 }}
                  >
                    {tr('Annulla')}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="vx-grid">
            <div className="form-group">
              <label>{tr('Data incontro')} *</label>
              <input
                type="date"
                value={formData.visitDate}
                onChange={(e) => setFormData({ ...formData, visitDate: e.target.value })}
                disabled={isEditMode}
                required
              />
            </div>
            <div className="form-group">
              <label>{tr('Partecipanti all\'incontro')}</label>
              <input
                type="text"
                value={formData.participants}
                onChange={(e) => setFormData(prev => ({ ...prev, participants: e.target.value }))}
                placeholder={tr('Nomi delle persone presenti...')}
              />
            </div>
          </div>

          <div className="vx-grid">
            <div className="form-group">
              <label>{tr('Viaggio')}</label>
              <select value={formData.tripId} onChange={(e) => setFormData(prev => ({ ...prev, tripId: e.target.value }))}>
                <option value="">{formData.meeting_type === 'in_person' ? tr('Automatico (viaggio in corso in quella data)') : tr('Nessun viaggio')}</option>
                {trips.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.name}{t.destination ? ` · ${t.destination}` : ''} ({String(t.startDate || '').split('-').reverse().join('/')}){t.user?.name ? ` · ${t.user.name}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label>{tr('Progetto (facoltativo)')}</label>
              <select value={formData.projectId} onChange={(e) => setFormData(prev => ({ ...prev, projectId: e.target.value }))} disabled={!formData.clientId}>
                <option value="">{formData.clientId ? tr('Nessun progetto') : tr('Scegli prima il cliente')}</option>
                {clientProjects.map(p => (
                  <option key={p.id} value={p.id}>{p.project_code ? `${p.project_code} · ` : ''}{p.project_name || tr('Progetto #{n}', { n: p.project_number })}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-group">
            <label>{tr('Tipo di incontro')}</label>
            <MeetingTypeChoice
              value={formData.meeting_type}
              onChange={(v) => setFormData(prev => ({ ...prev, meeting_type: v }))}
            />
          </div>

          <div className="form-group">
            <label>{tr('Stato')}</label>
            <VisitStatusChoice
              value={formData.status}
              onChange={(v) => setFormData(prev => ({ ...prev, status: v }))}
            />
          </div>

          <details
            className="vx-details"
            open={!!(formData.preparation || metadata.location || metadata.purpose || metadata.outcome) || undefined}
          >
            <summary>{tr('Preparazione e dettagli dell\'incontro')} <small>{tr('facoltativo')}</small></summary>
            <div className="vx-details-body">
              <div className="form-group">
                <label>{tr('Preparazione / Note pre-incontro')}</label>
                <textarea
                  value={formData.preparation}
                  onChange={(e) => setFormData(prev => ({ ...prev, preparation: e.target.value }))}
                  rows={4}
                  placeholder={tr('Note, punti in agenda, argomenti da discutere...')}
                />
              </div>
              <div className="vx-grid">
                <div className="form-group">
                  <label>{tr('Luogo')}</label>
                  <input
                    type="text"
                    placeholder={tr('es. ufficio di Milano, telefonata...')}
                    value={metadata.location}
                    onChange={e => setMetadata({ ...metadata, location: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>{tr('Scopo')}</label>
                  <input
                    type="text"
                    placeholder={tr('es. Presentazione prodotto...')}
                    value={metadata.purpose}
                    onChange={e => setMetadata({ ...metadata, purpose: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>{tr('Esito')}</label>
                  <input
                    type="text"
                    placeholder={tr('es. Positivo, serve follow-up...')}
                    value={metadata.outcome}
                    onChange={e => setMetadata({ ...metadata, outcome: e.target.value })}
                  />
                </div>
              </div>
            </div>
          </details>
          </div>

          <div className="vx-section">
            <h2>{tr('Report per fornitore')}</h2>
            <span>{tr('Una scheda per ogni marchio di cui avete parlato')}</span>
          </div>

          {formData.reports.map((report, index) => (
            <div key={index} className="vx-card vx-report">
              <div className="form-group">
                <label>{tr('Fornitore rappresentato')} *</label>
                <div className="vx-rephead">
                  <div className="vx-avatar">{(companies.find(c => c.id === report.companyId)?.name || '?').charAt(0)}</div>
                  <select
                    value={report.companyId}
                    onChange={(e) => handleReportChange(index, 'companyId', e.target.value)}
                    required
                    style={{ flex: '1 1 auto', minWidth: 0, width: 'auto' }}
                  >
                    <option value="">{tr('Seleziona fornitore')}</option>
                    {companies.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setShowNewCompanyForm(!showNewCompanyForm)}
                    className="vx-ghost"
                  >
                    {tr('+ Nuovo fornitore')}
                  </button>
                  {formData.reports.length > 1 && (
                    <button type="button" onClick={() => handleRemoveReport(index)} className="vx-link-danger">
                      {tr('Rimuovi')}
                    </button>
                  )}
                </div>

                {showNewCompanyForm && (
                  <div style={{ padding: '18px', backgroundColor: 'var(--color-bg-tertiary)', borderRadius: '12px', marginTop: '12px' }}>
                    <div className="form-group">
                      <label>{tr('Nome fornitore')}</label>
                      <input
                        type="text"
                        placeholder={tr('Nome')}
                        value={newCompanyData.name}
                        onChange={(e) => setNewCompanyData({ ...newCompanyData, name: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label>{tr('Paese')}</label>
                      <input
                        type="text"
                        placeholder={tr('Paese')}
                        value={newCompanyData.country}
                        onChange={(e) => setNewCompanyData({ ...newCompanyData, country: e.target.value })}
                      />
                    </div>
                    <div className="form-group">
                      <label>{tr('Settore (facoltativo)')}</label>
                      <input
                        type="text"
                        placeholder={tr('Es.: Tecnologia, Finanza, ecc.')}
                        value={newCompanyData.industry}
                        onChange={(e) => setNewCompanyData({ ...newCompanyData, industry: e.target.value })}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: '10px' }}>
                      <button type="button" onClick={handleCreateCompany} className="btn-primary" style={{ flex: 1 }}>
                        {tr('Crea fornitore')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowNewCompanyForm(false);
                          setNewCompanyData({ name: '', country: '', industry: '' });
                        }}
                        className="btn-secondary"
                        style={{ flex: 1 }}
                      >
                        {tr('Annulla')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="form-group">
                <label>{tr('Titolo sezione')} *</label>
                <input
                  type="text"
                  className="vx-title"
                  placeholder={tr('Di cosa si è parlato?')}
                  value={report.section}
                  onChange={(e) => handleReportChange(index, 'section', e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label>{tr('Report')} *</label>
                <textarea
                  className="vx-report-text"
                  placeholder={tr('Scrivi liberamente. Usa - per gli elenchi puntati.')}
                  value={report.content}
                  onChange={(e) => handleReportChange(index, 'content', e.target.value)}
                  rows={10}
                  required
                />
              </div>

              {/* Report-level attachments */}
              <div className="cv-attachments-section" style={{ marginTop: '0.25rem', marginBottom: '0.5rem' }}>
                <label>{tr('Allegati di questa sezione')}</label>
                <div
                  className="cv-attachment-dropzone"
                  style={{ marginBottom: '0.5rem' }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleReportAttachmentSelect(index, e.dataTransfer.files);
                  }}
                  onClick={() => {
                    const input = document.createElement('input');
                    input.type = 'file';
                    input.multiple = true;
                    input.onchange = (e) => {
                      const fileInput = e.target as HTMLInputElement;
                      handleReportAttachmentSelect(index, fileInput.files);
                    };
                    input.click();
                  }}
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                  <span>{tr('Trascina qui i file o clicca per caricarli')}</span>
                </div>
                {(reportAttachments[index] || []).length > 0 && (
                  <div className="cv-attachment-list">
                    {(reportAttachments[index] || []).map((file, fIdx) => (
                      <div key={fIdx} className="cv-attachment-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem', backgroundColor: 'var(--color-bg-secondary)', borderRadius: '4px', marginBottom: '0.25rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                          </svg>
                          <span style={{ fontSize: '0.875rem' }}>{file.name}</span>
                          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>{formatFileSize(file.size)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveReportAttachment(index, fIdx)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-error)', fontSize: '1rem' }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* Existing attachments (edit mode) */}
              {isEditMode && existingReports[index]?.attachments?.length > 0 && (
                <div style={{ marginTop: '0.5rem' }}>
                  <label style={{ display: 'block', marginBottom: '0.25rem', fontSize: '0.8rem', color: '#666' }}>{tr('Allegati esistenti:')}</label>
                  {existingReports[index].attachments.map((att: any) => (
                    <div key={att.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.4rem 0.5rem', backgroundColor: 'var(--color-bg-secondary)', borderRadius: '4px', marginBottom: '0.25rem', fontSize: '0.85rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span>📎</span>
                        <a
                          href="#"
                          onClick={async (e) => {
                            e.preventDefault();
                            await openSignedLink(() => apiService.getReportAttachmentLink(editId!, existingReports[index].id, att.id, 'preview'));
                          }}
                          style={{ color: 'var(--color-info)', textDecoration: 'underline' }}
                        >
                          {att.original_filename || att.filename}
                        </a>
                        <span style={{ color: '#999', fontSize: '0.75rem' }}>({(att.file_size / 1024 / 1024).toFixed(1)} MB)</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(tr('Eliminare questo allegato?'))) return;
                          try {
                            await apiService.deleteAttachment(editId!, existingReports[index].id, att.id);
                            setExistingReports(prev => prev.map((r, i) => i === index ? { ...r, attachments: r.attachments.filter((a: any) => a.id !== att.id) } : r));
                          } catch { alert(tr('Errore nell\'eliminazione dell\'allegato')); }
                        }}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-error)', fontSize: '1rem' }}
                      >
                        🗑
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Tasks for this report (edit mode - read-only display) */}
              {isEditMode && existingReports[index]?.id && getTasksForReport(existingReports[index].id).length > 0 && (
                  <div style={{ marginTop: '1rem', marginBottom: '1rem' }}>
                    <strong style={{ fontSize: '0.875rem' }}>{tr('Attività ({n})', { n: getTasksForReport(existingReports[index].id).length })}</strong>
                    <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '0.5rem', fontSize: '0.875rem' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid #e0e0e0', textAlign: 'left' }}>
                          <th style={{ padding: '0.5rem', color: '#666', fontWeight: '600', textTransform: 'uppercase', fontSize: '0.75rem' }}>{tr('Attività')}</th>
                          <th style={{ padding: '0.5rem', color: '#666', fontWeight: '600', textTransform: 'uppercase', fontSize: '0.75rem' }}>{tr('Assegnata a')}</th>
                          <th style={{ padding: '0.5rem', color: '#666', fontWeight: '600', textTransform: 'uppercase', fontSize: '0.75rem' }}>{tr('Scadenza')}</th>
                          <th style={{ padding: '0.5rem', color: '#666', fontWeight: '600', textTransform: 'uppercase', fontSize: '0.75rem' }}>{tr('Stato')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {getTasksForReport(existingReports[index].id).map((task: any) => (
                          <tr key={task.id} style={{ borderBottom: '1px solid #f0f0f0', cursor: 'pointer',  }} onDoubleClick={() => handleTaskNavigate(task.id)}>
                            <td style={{ padding: '0.5rem', color: 'var(--color-info)' }}>{task.title}</td>
                            <td style={{ padding: '0.5rem' }}>{task.assigned_to_user?.name || ''}</td>
                            <td style={{ padding: '0.5rem' }}>{task.due_date ? new Date(task.due_date).toLocaleDateString('it-IT') : ''}</td>
                            <td style={{ padding: '0.5rem' }}>{task.status || 'todo'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
              )}

              {/* Orders for this report's supplier */}
              {report.companyId && (getOrdersForReport(report.companyId).length > 0 || getNewOrdersForReport(report.companyId).length > 0) && (
                  <div style={{ marginTop: '1rem', marginBottom: '1rem' }}>
                    <strong style={{ fontSize: '0.875rem' }}>{tr('Ordini ({n})', { n: getOrdersForReport(report.companyId).length + getNewOrdersForReport(report.companyId).length })}</strong>
                    <div style={{ display: 'grid', gap: '0.75rem', marginTop: '0.5rem' }}>
                      {getOrdersForReport(report.companyId).map((order: any) => (
                        <div
                          key={order.id}
                          style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '6px', padding: '1rem', cursor: 'pointer', transition: 'box-shadow 0.2s' }}
                          onClick={() => navigate(`/orders/${order.id}/edit`)}
                          onMouseEnter={(e) => (e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,0,0,0.1)')}
                          onMouseLeave={(e) => (e.currentTarget.style.boxShadow = 'none')}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <div>
                              <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: '600' }}>{tr('Ordine #{id}', { id: order.id.substring(0, 8) })}</p>
                              <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: '#666' }}>
                                {tr('Data')}: {new Date(order.order_date).toLocaleDateString('it-IT')} | {tr('Pagamento')}: {order.payment_method} | {tr('Stato')}: {order.status || 'draft'}
                              </p>
                            </div>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); handleRemoveExistingOrder(order.id); }}
                                style={{ background: 'var(--color-error)', color: 'white', border: 'none', borderRadius: '4px', padding: '0.3rem 0.6rem', cursor: 'pointer', fontSize: '0.8rem' }}
                              >
                                {tr('Elimina')}
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                      {getNewOrdersForReport(report.companyId).map((order, idx) => {
                        const globalIdx = newOrders.indexOf(order);
                        return (
                          <div key={`new-${globalIdx}`} style={{ background: '#f9f9f9', border: '1px dashed #ddd', borderRadius: '6px', padding: '1rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                              <span style={{ fontSize: '0.8rem', fontWeight: '600', color: '#999' }}>{tr('Nuovo ordine (non salvato)')}</span>
                              <button type="button" onClick={() => handleRemoveNewOrder(globalIdx)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-error)', fontSize: '1rem' }}>×</button>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                              <div className="form-group" style={{ marginBottom: 0 }}>
                                <label>{tr('Data')} *</label>
                                <input type="date" value={order.order_date} onChange={(e) => handleOrderChange(true, globalIdx, 'order_date', e.target.value)} required />
                              </div>
                              <div className="form-group" style={{ marginBottom: 0 }}>
                                <label>{tr('Pagamento')}</label>
                                <select value={order.payment_method} onChange={(e) => handleOrderChange(true, globalIdx, 'payment_method', e.target.value)}>
                                  <option value="transfer">{tr('Bonifico bancario')}</option>
                                  <option value="cash">{tr('Contanti')}</option>
                                  <option value="check">{tr('Assegno')}</option>
                                  <option value="card">{tr('Carta')}</option>
                                </select>
                              </div>
                              <div className="form-group" style={{ marginBottom: 0 }}>
                                <label>{tr('Stato')}</label>
                                <select value={order.status} onChange={(e) => handleOrderChange(true, globalIdx, 'status', e.target.value)}>
                                  <option value="draft">{tr('Bozza')}</option>
                                  <option value="confirmed">{tr('Confermato')}</option>
                                  <option value="shipped">{tr('Spedito')}</option>
                                </select>
                              </div>
                              <div className="form-group" style={{ marginBottom: 0 }}>
                                <label>{tr('Note')}</label>
                                <input type="text" value={order.notes} onChange={(e) => handleOrderChange(true, globalIdx, 'notes', e.target.value)} placeholder={tr('Note...')} />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
              )}

              {!isEditMode && report.companyId && (
                <div className="vx-extras">
                  <button
                    type="button"
                    className="vx-ghost"
                    onClick={() => {
                      setTasks([...tasks, {
                        title: '',
                        companyId: report.companyId,
                        dueDate: '',
                        assignedToUserId: user?.id || '',
                        files: [],
                      }]);
                    }}
                  >
                    {tr('+ Attività')}
                  </button>
                </div>
              )}
            </div>
          ))}

          <button
            type="button"
            onClick={handleAddReport}
            className="vx-add"
          >
            {tr('+ Aggiungi un altro fornitore')}
          </button>

          <div className="vx-section">
            <h2>{tr('Attività e allegati')}</h2>
          </div>
          <div className="vx-card">

          {/* Inline tasks section */}
          {tasks.length > 0 && (
            <>
              <h3 style={{ marginTop: 0, fontSize: '18px' }}>{tr('Nuove attività')}</h3>
              <p style={{ fontSize: '0.875rem', color: 'var(--color-text-tertiary)', marginBottom: '0.75rem' }}>
                {isEditMode ? tr('Le attività verranno create al salvataggio.') : tr('Le attività verranno create alla registrazione dell\'incontro.')}
              </p>
            </>
          )}
          {tasks.map((task, idx) => (
            <div key={idx} style={{ padding: '0.75rem', marginBottom: '0.5rem', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', background: 'var(--color-bg-tertiary)' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr auto', gap: '0.5rem', alignItems: 'end' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>{tr('Attività')} *</label>
                  <input
                    type="text"
                    placeholder={tr('es. Inviare preventivo...')}
                    value={task.title}
                    onChange={e => { const t = [...tasks]; t[idx].title = e.target.value; setTasks(t); }}
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>{tr('Fornitore')}</label>
                  <select
                    value={task.companyId}
                    onChange={e => { const t = [...tasks]; t[idx].companyId = e.target.value; setTasks(t); }}
                  >
                    <option value="">{tr('Seleziona fornitore...')}</option>
                    {formData.reports.filter(r => r.companyId).map((r, i) => {
                      const co = companies.find(c => c.id === r.companyId);
                      return co ? <option key={i} value={co.id}>{co.name}</option> : null;
                    })}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>{tr('Assegnata a')}</label>
                  <select
                    value={task.assignedToUserId}
                    onChange={e => { const t = [...tasks]; t[idx].assignedToUserId = e.target.value; setTasks(t); }}
                  >
                    <option value="">{tr('Seleziona utente...')}</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>{tr('Scadenza')}</label>
                  <input
                    type="date"
                    value={task.dueDate}
                    onChange={e => { const t = [...tasks]; t[idx].dueDate = e.target.value; setTasks(t); }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setTasks(tasks.filter((_, i) => i !== idx))}
                  style={{ padding: '0.5rem', background: 'none', border: 'none', color: 'var(--color-error)', cursor: 'pointer', fontSize: '1.125rem' }}
                >
                  ×
                </button>
              </div>
              {/* Attachments for this task */}
              <div style={{ marginTop: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <label
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', cursor: 'pointer', fontSize: '0.8rem', color: 'var(--color-info)', padding: '4px 8px', border: '1px dashed var(--color-border)', borderRadius: 'var(--radius-sm)' }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>
                  </svg>
                  {tr('Allega file')}
                  <input
                    type="file"
                    multiple
                    style={{ display: 'none' }}
                    onChange={e => {
                      if (e.target.files) {
                        const t = [...tasks];
                        t[idx].files = [...(t[idx].files || []), ...Array.from(e.target.files!)];
                        setTasks(t);
                      }
                      e.target.value = '';
                    }}
                  />
                </label>
                {(task.files || []).map((file, fIdx) => (
                  <span key={fIdx} style={{ fontSize: '0.75rem', background: 'var(--color-bg-secondary, #f5f3ee)', padding: '2px 8px', borderRadius: '10px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    {file.name}
                    <button
                      type="button"
                      onClick={() => { const t = [...tasks]; t[idx].files = t[idx].files.filter((_, i) => i !== fIdx); setTasks(t); }}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--color-error)', fontSize: '0.75rem', padding: '0 2px' }}
                    >✕</button>
                  </span>
                ))}
              </div>
            </div>
          ))}
          {!isEditMode && (
            <button
              type="button"
              onClick={() => setTasks([...tasks, { title: '', companyId: formData.reports[0]?.companyId || '', dueDate: '', assignedToUserId: '', files: [] }])}
              className="vx-ghost"
              style={{ marginBottom: '0.5rem' }}
            >
              {tr('+ Aggiungi attività')}
            </button>
          )}

          {/* Direct File Attachments */}
          <div className="cv-attachments-section" style={{ marginTop: '1.25rem', marginBottom: 0 }}>
            <label>{tr('Allegati dell\'incontro')} {isEditMode && existingDirectAttachments.length > 0 ? `(${existingDirectAttachments.length})` : ''}</label>

            {isEditMode && existingDirectAttachments.length > 0 && (
              <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 0.75rem 0' }}>
                {existingDirectAttachments.map((att: any) => (
                  <li key={att.id} style={{ marginBottom: '0.4rem', fontSize: '0.875rem', display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0.6rem', border: '1px solid #e0e0e0', borderRadius: '4px', background: '#fafafa' }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                    </svg>
                    <span style={{ flex: 1 }}>{att.filename}</span>
                    {att.file_size && <span style={{ fontSize: '0.75rem', color: '#999' }}>{formatFileSize(att.file_size)}</span>}
                    <button
                      type="button"
                      onClick={() => openDirectAttachment(att)}
                      style={{ fontSize: '0.8rem', color: '#fff', background: 'var(--color-info)', border: 'none', padding: '2px 8px', borderRadius: '4px', cursor: 'pointer' }}
                    >
                      {tr('Apri')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteExistingDirectAttachment(att)}
                      disabled={deletingDirectAttId === att.id}
                      style={{ fontSize: '0.8rem', color: '#fff', background: '#c0392b', border: 'none', padding: '2px 8px', borderRadius: '4px', cursor: deletingDirectAttId === att.id ? 'wait' : 'pointer' }}
                      title={tr('Elimina allegato')}
                    >
                      {deletingDirectAttId === att.id ? '…' : '×'}
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <div
              className={`cv-attachment-dropzone ${dragOver ? 'drag-over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); handleDirectFileSelect(e.dataTransfer.files); }}
              onClick={() => directFileInputRef.current?.click()}
            >
              <input
                ref={directFileInputRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => handleDirectFileSelect(e.target.files)}
              />
              <span>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ verticalAlign: 'middle', marginRight: '8px' }}>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
                </svg>
                {tr('Trascina qui i file o clicca per caricarli')}
              </span>
            </div>

            {pendingDirectFiles.length > 0 && (
              <div className="cv-attachment-list">
                {pendingDirectFiles.map((file, idx) => (
                  <div key={idx} className="cv-attachment-item">
                    <div className="attachment-info">
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                      </svg>
                      <span className="attachment-name">{file.name}</span>
                      <span className="attachment-size">{formatFileSize(file.size)}</span>
                      <span className="attachment-pending-badge">{tr('In attesa di caricamento')}</span>
                    </div>
                    <button
                      type="button"
                      className="attachment-delete"
                      onClick={() => handleRemovePendingDirectFile(idx)}
                      title={tr('Rimuovi')}
                    >
                      &times;
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          </div>

          {/* Visit-level Tasks (edit mode - tasks not linked to any report) */}
          {isEditMode && visitLevelTasks.length > 0 && (
            <div style={{ marginTop: '1.5rem', marginBottom: '1rem' }}>
              <h3>{tr('Attività dell\'incontro')}</h3>
              <div style={{ background: 'white', border: '1px solid #e0e0e0', borderRadius: '8px', padding: '1.5rem' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid #e0e0e0', textAlign: 'left' }}>
                      <th style={{ padding: '0.5rem', color: '#666', fontWeight: '600', textTransform: 'uppercase', fontSize: '0.75rem' }}>{tr('Attività')}</th>
                      <th style={{ padding: '0.5rem', color: '#666', fontWeight: '600', textTransform: 'uppercase', fontSize: '0.75rem' }}>{tr('Assegnata a')}</th>
                      <th style={{ padding: '0.5rem', color: '#666', fontWeight: '600', textTransform: 'uppercase', fontSize: '0.75rem' }}>{tr('Scadenza')}</th>
                      <th style={{ padding: '0.5rem', color: '#666', fontWeight: '600', textTransform: 'uppercase', fontSize: '0.75rem' }}>{tr('Stato')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visitLevelTasks.map((task: any) => (
                      <tr key={task.id} style={{ borderBottom: '1px solid #f0f0f0', cursor: 'pointer',  }} onDoubleClick={() => handleTaskNavigate(task.id)}>
                        <td style={{ padding: '0.5rem', color: 'var(--color-info)' }}>{task.title}</td>
                        <td style={{ padding: '0.5rem' }}>{task.assigned_to_user?.name || ''}</td>
                        <td style={{ padding: '0.5rem' }}>{task.due_date ? new Date(task.due_date).toLocaleDateString('it-IT') : ''}</td>
                        <td style={{ padding: '0.5rem' }}>{task.status || 'todo'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="vx-actionbar">
            <div className="vx-actionbar-inner">
              <button
                type="button"
                onClick={() => navigate('/visits')}
                className="btn-secondary"
              >
                {tr('Annulla')}
              </button>
              <button type="submit" disabled={isSubmitting} className="btn-primary">
                {isEditMode ? (isSubmitting ? tr('Salvataggio...') : tr('Salva modifiche')) : (isSubmitting ? tr('Registrazione...') : tr('Registra incontro'))}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
