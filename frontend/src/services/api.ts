import axios, { AxiosInstance, AxiosError } from 'axios';
import { ApiResponse } from '../types';
import { config } from '../config';
import { offlineDB } from './offlineDB';
import { syncEngine } from './syncEngine';
import { setServerUnreachable, markTodosSaved } from './connectivity';
import { isOnlineOnlyWrite, isQueueableTodoWrite, applyOfflineTodoWrite, getOfflineTodoUpdates } from './offlineTodos';

const API_BASE_URL = config.API_BASE_URL;

// ---- Simultaneous edits --------------------------------------------------
// When a record is opened (GET /<type>/<id>) the server time is remembered; a
// later save of that record sends it back, and the server answers 409 if
// someone else saved the same record in between (see editConflict.ts).
const RECORD_ID_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;
const loadedAt = new Map<string, string>();
const recordOf = (url?: string): { key: string; exact: boolean } | null => {
  const path = String(url || '').replace(/^https?:\/\/[^/]+/, '').split('?')[0].replace(/^\/api(?=\/)/, '');
  const parts = path.split('/').filter(Boolean);
  const id = parts.slice(1).find(p => RECORD_ID_RE.test(p));
  if (!parts[0] || !id) return null;
  return { key: `${parts[0]}/${id}`, exact: parts.length === 2 && parts[1] === id };
};
/** Italian names of record fields, for the change history and edit warnings. */
export const FIELD_LABELS: Record<string, string> = {
  status: 'stato', notes: 'note', note: 'note', name: 'nome', visit_date: 'data', meeting_type: 'tipo incontro',
  preparation: 'preparazione', participants: 'partecipanti', trip_id: 'viaggio', project_id: 'progetto',
  client_id: 'cliente', company_id: 'azienda', supplier_id: 'azienda', content: 'testo', section: 'sezione',
  description: 'descrizione', quantity: 'quantità', sent_date: 'data invio', requested_date: 'data richiesta',
  startDate: 'data inizio', endDate: 'data fine', destination: 'destinazione', days: 'programma', hotels: 'hotel',
  project_name: 'nome progetto', offer_date: 'data offerta', valid_until: 'validità', items: 'righe', file: 'file',
  email: 'email', phone: 'telefono', address: 'indirizzo', country: 'nazione', city: 'città',
  exclusivity: 'esclusiva', territory: 'territorio', valid_from: 'valida dal', valid_to: 'valida fino al',
  series: 'serie', decision: 'decisione', title: 'titolo',
};
const fmtConflictTime = (d?: string) => {
  const x = d ? new Date(d) : null;
  return x && !isNaN(x.getTime()) ? x.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '';
};

class ApiService {
  private api: AxiosInstance;

  // ---- In-memory SWR cache for instant navigation ----
  private memoryCache = new Map<string, { data: any; timestamp: number }>();
  private pendingRefreshes = new Set<string>();
  // Bumped on every successful save/delete: answers to GETs sent before it are
  // stale and must not go back into the cache (lists show changes at once)
  private cacheGen = 0;
  private readonly MEMORY_CACHE_TTL = 5 * 60 * 1000; // 5 min

  private getCacheKey(url: string, params?: Record<string, any>): string {
    return params && Object.keys(params).length > 0
      ? `${url}?${JSON.stringify(params)}`
      : url;
  }

  /**
   * Stale-while-revalidate GET: serves from in-memory cache instantly,
   * refreshes in background. Falls through to network on cache miss.
   */
  private async cachedGet<T = any>(url: string, options?: { params?: Record<string, any> }): Promise<{ data: T }> {
    const cacheKey = this.getCacheKey(url, options?.params);
    const cached = this.memoryCache.get(cacheKey);

    if (cached && (Date.now() - cached.timestamp) < this.MEMORY_CACHE_TTL) {
      // Background refresh (fire-and-forget, deduplicated)
      if (!this.pendingRefreshes.has(cacheKey)) {
        this.pendingRefreshes.add(cacheKey);
        const gen = this.cacheGen;
        this.api.get<T>(url, options)
          .then(res => {
            if (gen === this.cacheGen) this.memoryCache.set(cacheKey, { data: res.data, timestamp: Date.now() });
          })
          .catch(() => {})
          .finally(() => this.pendingRefreshes.delete(cacheKey));
      }
      return { data: cached.data };
    }

    // Cache miss → normal network request
    const gen = this.cacheGen;
    const response = await this.api.get<T>(url, options);
    if (gen === this.cacheGen) this.memoryCache.set(cacheKey, { data: response.data, timestamp: Date.now() });
    return response;
  }

  /**
   * Warm memory cache from IndexedDB on app startup.
   * Gives instant renders even on cold page loads.
   */
  async warmMemoryCache(): Promise<void> {
    const storeToUrl: Record<string, string> = {
      clients: '/clients',
      companies: '/companies',
      visits: '/visits',
      todos: '/todos',
      users: '/admin/users',
    };

    const promises = Object.entries(storeToUrl).map(async ([store, url]) => {
      try {
        const data = await offlineDB.getData(store);
        if (data && data.length > 0) {
          const cacheKey = this.getCacheKey(url);
          // Only set if not already in memory (don't overwrite fresher data)
          if (!this.memoryCache.has(cacheKey)) {
            this.memoryCache.set(cacheKey, {
              data: { success: true, data },
              // Mark slightly stale so next real request triggers background refresh
              timestamp: Date.now() - (this.MEMORY_CACHE_TTL - 60000),
            });
          }
        }
      } catch { /* non-critical */ }
    });

    await Promise.all(promises);
  }

  constructor() {
    this.api = axios.create({
      baseURL: API_BASE_URL,
      timeout: 8000, // 8 second timeout - makes requests fail fast when WiFi is off
    });

    // Changes made offline were just sent by the sync engine (plain axios, not this instance):
    // lists read before are out of date
    window.addEventListener('sync:end', () => { this.cacheGen++; this.memoryCache.clear(); });

    // Request interceptor - add auth token and handle offline
    this.api.interceptors.request.use(
      (config) => {
        const token = localStorage.getItem('token');
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
        }
        // When browser reports offline, use an extremely short timeout so the
        // error interceptor fires near-instantly and can serve from cache.
        // We do NOT reject here because navigator.onLine is unreliable in Safari.
        // Instead we let the request fail fast via timeout.
        // Simultaneous edits: say when this record was opened
        const method = (config.method || '').toLowerCase();
        (config as any)._cacheGen = this.cacheGen;
        if (method === 'put' || method === 'patch') {
          const rec = recordOf(config.url);
          const at = rec && loadedAt.get(rec.key);
          if (at && !config.headers['X-Force-Save']) config.headers['X-Loaded-At'] = at;
        }
        if (!navigator.onLine) {
          config.timeout = 1;
          // Mark the config so the error interceptor knows it was offline
          (config as any)._offlineShortCircuit = true;
        }
        return config;
      },
      (error) => Promise.reject(error)
    );

    // Response interceptor - cache GET requests and handle offline
    this.api.interceptors.response.use(
      (response) => {
        // The server answered: it is reachable (Da Fare leaves the offline mode)
        setServerUnreachable(false);
        if ((response.config.method || '').toLowerCase() === 'get'
            && /\/todos(\/my)?$/.test((response.config.url || '').split('?')[0])) {
          markTodosSaved();
        }
        // Simultaneous edits: remember when the record was opened or last saved by us
        const serverTime = response.headers?.['x-server-time'];
        const rec = serverTime ? recordOf(response.config.url) : null;
        if (rec && serverTime) {
          const m = (response.config.method || '').toLowerCase();
          if ((m === 'get' && rec.exact) || ((m === 'put' || m === 'patch') && loadedAt.has(rec.key))) {
            loadedAt.set(rec.key, serverTime);
          }
        }
        const method = (response.config.method || '').toLowerCase();
        if (method && method !== 'get') {
          // Something was saved or deleted: lists read before it are out of date
          this.cacheGen++;
          this.memoryCache.clear();
        }
        if (method === 'get' && (response.status === 200 || response.status === 304)
            && (response.config as any)._cacheGen === this.cacheGen) {
          const url = response.config.url || '';

          // Populate in-memory cache (instant for SWR)
          const cacheKey = this.getCacheKey(url, response.config.params);
          this.memoryCache.set(cacheKey, { data: response.data, timestamp: Date.now() });

          // Persist to IndexedDB (for offline + cold start)
          if (this.shouldCacheUrl(url)) {
            this.cacheResponse(url, response.data, response.config.params);
          }
        }
        return response;
      },
      async (error: AxiosError) => {
        // Simultaneous edits: someone else saved this record after it was opened here
        const conflict: any = error.response?.status === 409 ? error.response.data : null;
        if (conflict?.conflict && error.config) {
          const when = fmtConflictTime(conflict.changed_at);
          const what = Array.isArray(conflict.fields) && conflict.fields.length ? `\nCampi toccati: ${conflict.fields.map((f: string) => FIELD_LABELS[f] || f.replace(/_/g, ' ')).join(', ')}.` : '';
          const overwrite = window.confirm(
            `${conflict.changed_by || 'Un altro utente'} ha modificato questa scheda${when ? ` alle ${when}` : ''} mentre la stavi modificando.${what}\n\n`
            + `OK: salva comunque le tue modifiche (sovrascrivono le sue sugli stessi campi).\n`
            + `Annulla: non salvare, poi ricarica la pagina per vedere le sue modifiche.`);
          if (overwrite) {
            const cfg: any = error.config;
            if (cfg.headers && typeof cfg.headers.set === 'function') {
              cfg.headers.set('X-Force-Save', '1'); cfg.headers.delete('X-Loaded-At');
            } else {
              cfg.headers = { ...(cfg.headers || {}), 'X-Force-Save': '1' };
              delete cfg.headers['X-Loaded-At'];
            }
            return this.api.request(cfg);
          }
          // Forms show either response.data.error or error.message: set both
          const text = `Non salvato: ${conflict.changed_by || 'un altro utente'} ha modificato questa scheda${when ? ` alle ${when}` : ''}. Ricarica la pagina per vedere le sue modifiche.`;
          conflict.error = text;
          error.message = text;
          return Promise.reject(error);
        }
        // Detect network error: no response at all = server unreachable (offline or server down)
        // Be broad: ANY request that has no response means we couldn't reach the server
        const isNetworkError = !error.response;
        const isOffline = isNetworkError || !navigator.onLine;
        if (isOffline) setServerUnreachable(true);

        // --- OFFLINE GET: serve from IndexedDB cache ---
        if (isOffline && error.config?.method === 'get') {
          const url = error.config.url || '';
          const params = error.config.params;
          // Da Fare: one task (also one created offline), its developments, other sub-lists
          const todoPath = url.split('?')[0].match(/\/todos\/([^/]+)(\/[^/]+)?$/);
          if (todoPath && todoPath[1] !== 'my') {
            const offlineOk = (data: any) => Promise.resolve({
              data: { success: true, data }, status: 200, statusText: 'OK (from cache)', headers: {}, config: error.config || {},
            } as any);
            if (!todoPath[2]) {
              try {
                const all = await offlineDB.getData('todos');
                const one = all.find((x: any) => x.id === todoPath[1]);
                if (one) return offlineOk(one);
              } catch { /* not in the local copy */ }
              return Promise.reject(error);
            }
            if (todoPath[2] === '/updates') {
              try { return offlineOk((await getOfflineTodoUpdates(url)) || []); } catch { return offlineOk([]); }
            }
            return offlineOk([]);
          }
          try {
            const cachedData = await this.getCachedResponse(url, params);
            if (cachedData !== null) {
              return Promise.resolve({
                data: { success: true, data: cachedData },
                status: 200,
                statusText: 'OK (from cache)',
                headers: {},
                config: error.config || {},
              } as any);
            }
          } catch (cacheErr) {
            console.warn('[Offline] Cache lookup failed:', cacheErr);
          }
          // No cache found - return empty success for lists, reject for single items
          const cleanUrl = url.split('?')[0];
          const isSingleItem = /\/[a-f0-9-]{8,}$/.test(cleanUrl);
          if (!isSingleItem) {
            return Promise.resolve({
              data: { success: true, data: [] },
              status: 200,
              statusText: 'OK (empty cache)',
              headers: {},
              config: error.config || {},
            } as any);
          }
        }

        // --- OFFLINE POST/PUT/DELETE: optimistic updates ---
        // SKIP auth endpoints - they must fail so AuthContext can try offline auth
        const requestUrl = error.config?.url || '';
        // File uploads (price lists, invoices…) are never queued: they cannot be
        // replayed later and would leave "1 operazione in sospeso" stuck
        const isUpload = typeof FormData !== 'undefined' && error.config?.data instanceof FormData;
        const writeMethod = (error.config?.method || 'get').toLowerCase();
        // Da Fare: attachments, exports and emails need the server (not queued)
        if (isOffline && writeMethod !== 'get' && (isOnlineOnlyWrite(requestUrl) || (isUpload && requestUrl.includes('/todos')))) {
          error.message = 'offline';
          return Promise.reject(error);
        }
        // Da Fare: a task change made offline goes in the queue and into the local copy at once
        if (isOffline && ['post', 'put', 'patch', 'delete'].includes(writeMethod) && isQueueableTodoWrite(requestUrl)) {
          const fullUrl = requestUrl.startsWith('http') ? requestUrl : (error.config?.baseURL || '') + requestUrl;
          let body: any = error.config?.data;
          if (typeof body === 'string') { try { body = JSON.parse(body); } catch { /* keep */ } }
          const tempId = writeMethod === 'post' ? `temp_${Date.now()}_${Math.random().toString(36).slice(2, 11)}` : undefined;
          try {
            await offlineDB.addToSyncQueue(writeMethod.toUpperCase(), fullUrl, tempId ? { ...(body || {}), _tempId: tempId } : body, { 'Content-Type': 'application/json' });
          } catch (e) {
            console.warn('[Offline] Failed to queue task change:', e);
            return Promise.reject(error);
          }
          let result: any = null;
          try { result = await applyOfflineTodoWrite(writeMethod, fullUrl, body, tempId); } catch (e) { console.warn('[Offline] Local task copy not updated:', e); }
          // Lists read before this change are out of date
          this.cacheGen++;
          this.memoryCache.clear();
          window.dispatchEvent(new Event('app:queue-changed'));
          return Promise.resolve({
            data: { success: true, data: result, offline: true },
            status: writeMethod === 'post' ? 201 : 200,
            statusText: 'Saved offline (queued)',
            headers: {},
            config: error.config || {},
          } as any);
        }
        if (isOffline && !isUpload && ['post', 'put', 'delete'].includes(error.config?.method || '') && !requestUrl.includes('/auth/')) {
          const method = error.config?.method?.toUpperCase() || 'POST';
          // Build the FULL URL (baseURL + url) so the sync engine sends to the right server
          const relativeUrl = error.config?.url || '';
          const baseUrl = error.config?.baseURL || '';
          const url = relativeUrl.startsWith('http') ? relativeUrl : baseUrl + relativeUrl;
          const data = error.config?.data;

          // Parse data if it's a serialized JSON string (axios transforms it)
          let parsedData = data;
          if (typeof data === 'string') {
            try { parsedData = JSON.parse(data); } catch { parsedData = data; }
          }

          // POST: generate temp ID for optimistic response AND sync queue mapping
          const tempId = method === 'POST'
            ? `temp_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
            : undefined;

          // Queue for sync (non-blocking)
          // Include _tempId so the sync engine can map temp→real ID after server responds
          try {
            const queueData = tempId ? { ...parsedData, _tempId: tempId } : parsedData;
            await offlineDB.addToSyncQueue(method, url, queueData, {
              'Content-Type': 'application/json',
            });
          } catch (syncError) {
            console.warn('[Offline] Failed to queue for sync:', syncError);
          }

          // POST: store optimistically in IndexedDB
          if (method === 'POST' && tempId) {
            const storeName = this.getStoreNameFromUrl(url);

            if (storeName && parsedData) {
              const optimisticItem = {
                ...parsedData,
                id: tempId,
                name: parsedData.name || '',
                sync_status: 'pending',
                last_modified: Date.now(),
                version: 1,
                timestamp: Date.now(),
              };

              try {
                await offlineDB.upsertData(storeName, optimisticItem);
              } catch (e) { /* non-critical */ }

              return Promise.resolve({
                data: { success: true, data: optimisticItem },
                status: 201,
                statusText: 'Created (offline)',
                headers: {},
                config: error.config || {},
              } as any);
            }
          }

          // PUT: update existing record optimistically
          if (method === 'PUT') {
            const storeName = this.getStoreNameFromUrl(url);
            const cleanUrl = url.split('?')[0];
            const idMatch = cleanUrl.match(/\/([a-f0-9-]{8,})(?:\/|$)/);
            if (storeName && idMatch && parsedData) {
              const id = idMatch[1];
              const optimisticItem = {
                ...parsedData,
                id,
                sync_status: 'pending',
                last_modified: Date.now(),
                timestamp: Date.now(),
              };

              try {
                await offlineDB.upsertData(storeName, optimisticItem);
              } catch (e) { /* non-critical */ }

              return Promise.resolve({
                data: { success: true, data: optimisticItem },
                status: 200,
                statusText: 'Updated (offline)',
                headers: {},
                config: error.config || {},
              } as any);
            }
          }

          // DELETE: mark as pending deletion
          if (method === 'DELETE') {
            const storeName = this.getStoreNameFromUrl(url);
            const cleanUrl = url.split('?')[0];
            const idMatch = cleanUrl.match(/\/([a-f0-9-]{8,})(?:\/|$)/);
            if (storeName && idMatch) {
              try {
                await offlineDB.updateSyncStatus(storeName, idMatch[1], 'pending');
              } catch (e) { /* non-critical */ }

              return Promise.resolve({
                data: { success: true, message: 'Deletion queued' },
                status: 200,
                statusText: 'Deleted (offline)',
                headers: {},
                config: error.config || {},
              } as any);
            }
          }

          // Fallback for any offline write
          return Promise.resolve({
            data: { success: true, message: 'Request queued for sync' },
            status: 202,
            statusText: 'Accepted (queued)',
            headers: {},
            config: error.config || {},
          } as any);
        }

        return Promise.reject(error);
      }
    );
  }

  // ---- Store name extraction ----
  private static readonly VALID_STORES = new Set([
    'users', 'clients', 'companies', 'visits', 'reports',
    'attachments', 'permissions', 'todos', 'orders',
  ]);

  private getStoreNameFromUrl(url: string): string | null {
    const cleanUrl = url.split('?')[0];
    if (cleanUrl.includes('/admin/users')) return 'users';
    if (cleanUrl.includes('/admin/permissions')) return 'permissions';
    if (cleanUrl.includes('/admin/reports')) return 'reports';

    const parts = cleanUrl.split('/').filter(p => p.length > 0);
    for (let i = parts.length - 1; i >= 0; i--) {
      if (ApiService.VALID_STORES.has(parts[i])) return parts[i];
    }
    return null;
  }

  // ---- Determine if a URL should be cached ----
  // Only cache entity list and detail endpoints, NOT sub-resource actions
  // e.g. YES: /clients, /visits/uuid   NO: /visits/uuid/can-delete, /orders/uuid/export-pdf
  private shouldCacheUrl(url: string): boolean {
    const cleanUrl = url.split('?')[0];
    const storeName = this.getStoreNameFromUrl(url);
    if (!storeName) return false;

    // Find the store name position in the URL
    const storePos = cleanUrl.lastIndexOf('/' + storeName);
    if (storePos === -1) return false;

    // Get everything after the store name
    const afterStore = cleanUrl.substring(storePos + storeName.length + 1);

    // Allow: empty (list), /uuid (detail), /my (todos/my)
    if (afterStore === '' || afterStore === '/') return true;
    if (/^\/[a-f0-9-]{8,}$/.test(afterStore)) return true;
    if (afterStore === '/my') return true;

    return false;
  }

  // ---- Cache a GET response into IndexedDB ----
  private async cacheResponse(url: string, data: any, params?: Record<string, any>): Promise<void> {
    try {
      const storeName = this.getStoreNameFromUrl(url);
      if (!storeName) return;

      // Extract actual data from API response envelope { success, data }
      const actualData = data?.data !== undefined ? data.data : data;
      if (actualData === null || actualData === undefined) return;

      const cleanUrl = url.split('?')[0];
      const isSingleItem = /\/[a-f0-9-]{8,}$/.test(cleanUrl);

      if (isSingleItem && !Array.isArray(actualData)) {
        // Single item → upsert (do NOT clear store)
        if (typeof actualData === 'object' && actualData.id) {
          await offlineDB.upsertData(storeName, actualData);
        }
      } else if (params && Object.keys(params).length > 0) {
        // Filtered query (e.g. /orders?visit_id=xxx) → upsert each item (do NOT clear store)
        const items = Array.isArray(actualData) ? actualData : [actualData];
        const validItems = items.filter((item: any) => item && typeof item === 'object' && item.id);
        if (validItems.length > 0) {
          await offlineDB.upsertBatch(storeName, validItems);
        }
      } else {
        // Unfiltered list → replace entire store
        const items = Array.isArray(actualData) ? actualData : [actualData];
        await offlineDB.saveData(storeName, items);
      }
    } catch (error) {
      console.warn('[Cache] Failed to cache response:', error);
    }
  }

  // ---- Retrieve cached data from IndexedDB ----
  private async getCachedResponse(url: string, params?: Record<string, any>): Promise<any | null> {
    try {
      const storeName = this.getStoreNameFromUrl(url);
      if (!storeName) return null;

      const cachedData = await offlineDB.getData(storeName);
      if (!cachedData || cachedData.length === 0) return null;

      // Single item by UUID at end of URL
      const cleanUrl = url.split('?')[0];
      const idMatch = cleanUrl.match(/\/([a-f0-9-]{8,})$/);
      if (idMatch) {
        return cachedData.find((item: any) => item.id === idMatch[1]) || null;
      }

      // Filtered query via params
      if (params && Object.keys(params).length > 0) {
        let filtered = cachedData;
        for (const [key, value] of Object.entries(params)) {
          if (value !== undefined && value !== null) {
            filtered = filtered.filter((item: any) => String(item[key]) === String(value));
          }
        }
        return filtered;
      }

      return cachedData;
    } catch (error) {
      console.warn('[Cache] Failed to retrieve cached response:', error);
      return null;
    }
  }

  // Auth
  async register(email: string, name: string, password: string, role: string = 'sales_rep') {
    const response = await this.api.post<ApiResponse<any>>('/auth/register', {
      email,
      name,
      password,
      role,
    });
    return response.data;
  }

  async login(email: string, password: string) {
    const response = await this.api.post<ApiResponse<any>>('/auth/login', {
      email,
      password,
    });
    return response.data;
  }

  async getMyAreas() {
    const response = await this.api.get<ApiResponse<any>>('/auth/my-areas');
    return response.data;
  }

  async getSidebarMenuOrder() {
    const response = await this.api.get<ApiResponse<string[]>>('/auth/sidebar-menu-order');
    return response.data;
  }

  async saveSidebarMenuOrder(menuOrder: string[]) {
    const response = await this.api.post<ApiResponse<string[]>>('/auth/sidebar-menu-order', { menuOrder });
    return response.data;
  }

  // ---- Microsoft / Outlook integration ----
  async getMicrosoftStatus() {
    const response = await this.api.get<ApiResponse<{ connected: boolean; email: string | null; configured: boolean }>>('/auth/microsoft/status');
    return response.data;
  }

  async connectMicrosoft() {
    const response = await this.api.get<ApiResponse<{ url: string }>>('/auth/microsoft/connect');
    return response.data;
  }

  async disconnectMicrosoft() {
    const response = await this.api.post<ApiResponse<any>>('/auth/microsoft/disconnect');
    return response.data;
  }

  async createOutlookDraft(visitId: string, data: { reportId?: string; subject?: string; body?: string; to?: string[] }) {
    const response = await this.api.post<ApiResponse<{ webLink: string }>>(`/visits/${visitId}/outlook-draft`, data);
    return response.data;
  }

  async createOutlookDraftMulti(data: { visitIds?: string[]; companyId?: string; companyIds?: string[]; startDate?: string; endDate?: string; clientId?: string; userId?: string; subject?: string; body?: string; to?: string[] }) {
    const response = await this.api.post<ApiResponse<{ webLink: string; count: number }>>(`/visits/outlook-draft-multi`, data);
    return response.data;
  }

  // Clients
  async createClient(name: string, country: string, notes?: string, role?: string, company_ids?: string[], city?: string, has_showroom?: boolean) {
    const response = await this.api.post<ApiResponse<any>>('/clients', {
      name,
      country,
      city,
      notes,
      role,
      company_ids,
      has_showroom,
    });
    return response.data;
  }

  async getClients() {
    const response = await this.cachedGet<ApiResponse<any>>('/clients');
    return response.data;
  }

  async getClient(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/clients/${id}`);
    return response.data;
  }

  async updateClient(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/clients/${id}`, data);
    return response.data;
  }

  async deleteClient(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/clients/${id}`);
    return response.data;
  }

  async mergeClients(fromId: string, toId: string) {
    const response = await this.api.post<ApiResponse<any>>(`/clients/${fromId}/merge-into/${toId}`);
    return response.data;
  }

  async getClientReferrals(clientId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/clients/${clientId}/referrals`);
    return response.data;
  }

  async addClientReferral(clientId: string, linkedClientId: string, notes?: string) {
    const response = await this.api.post<ApiResponse<any>>(`/clients/${clientId}/referrals`, { linkedClientId, notes });
    return response.data;
  }

  async deleteClientReferral(clientId: string, relId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/clients/${clientId}/referrals/${relId}`);
    return response.data;
  }

  async addClientContact(clientId: string, data: { name: string; role?: string; email?: string; phone?: string; wechat?: string; notes?: string }) {
    const response = await this.api.post<ApiResponse<any>>(`/clients/${clientId}/contacts`, data);
    return response.data;
  }

  async getClientContacts(clientId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/clients/${clientId}/contacts`);
    return response.data;
  }

  async updateClientContact(contactId: string, data: { name?: string; role?: string; email?: string; phone?: string; wechat?: string; notes?: string }) {
    const response = await this.api.put<ApiResponse<any>>(`/clients/contacts/${contactId}`, data);
    return response.data;
  }

  async deleteClientContact(contactId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/clients/contacts/${contactId}`);
    return response.data;
  }

  async uploadBusinessCard(clientId: string, contactId: string, file: File, side: 'front' | 'back' = 'front') {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('side', side);
    const response = await this.api.post(`/clients/${clientId}/contacts/${contactId}/business-card?side=${side}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    this.memoryCache.clear();
    return response.data;
  }

  async downloadBusinessCard(clientId: string, contactId: string, side: 'front' | 'back' = 'front') {
    const response = await this.api.get(`/clients/${clientId}/contacts/${contactId}/business-card/download?side=${side}`);
    return response.data;
  }

  async deleteBusinessCard(clientId: string, contactId: string, side: 'front' | 'back' = 'front') {
    const response = await this.api.delete(`/clients/${clientId}/contacts/${contactId}/business-card?side=${side}`);
    this.memoryCache.clear();
    return response.data;
  }

  /** OCR del fronte del biglietto da visita → estrae i campi del contatto. */
  async ocrBusinessCard(file: File): Promise<ApiResponse<{ name: string; role: string; email: string; phone: string; wechat: string; notes: string }>> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/clients/contacts/ocr-business-card`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000, // l'OCR può richiedere più tempo
    });
    return response.data;
  }

  // Companies
  async createCompany(name: string, country: string, industry?: string) {
    const response = await this.api.post<ApiResponse<any>>('/companies', {
      name,
      country,
      industry,
    });
    return response.data;
  }

  async getCompanies() {
    const response = await this.cachedGet<ApiResponse<any>>('/companies');
    return response.data;
  }

  async getCompany(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/companies/${id}`);
    return response.data;
  }

  async updateCompany(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/companies/${id}`, data);
    return response.data;
  }

  async deleteCompany(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/companies/${id}`);
    this.memoryCache.clear();
    return response.data;
  }

  /** Moves everything of a duplicate company onto `targetId`, then deletes the duplicate. */
  async mergeCompany(id: string, targetId: string) {
    const response = await this.api.post<ApiResponse<any>>(`/companies/${id}/merge`, { target_id: targetId });
    this.memoryCache.clear();
    return response.data;
  }

  async getCompanyUsage(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/companies/${id}/usage`);
    return response.data;
  }

  // Visits
  async createVisit(clientId: string, visitDate: string, reports: any[], options?: { status?: string; preparation?: string; meeting_type?: string; participants?: string; trip_id?: string; project_id?: string }) {
    const response = await this.api.post<ApiResponse<any>>('/visits', {
      client_id: clientId,
      visit_date: visitDate,
      reports,
      ...(options?.status && { status: options.status }),
      ...(options?.preparation && { preparation: options.preparation }),
      ...(options?.meeting_type && { meeting_type: options.meeting_type }),
      ...(options?.participants && { participants: options.participants }),
      ...(options?.trip_id && { trip_id: options.trip_id }),
      ...(options?.project_id && { project_id: options.project_id }),
    });
    return response.data;
  }

  async updateVisit(visitId: string, data: { status?: string; preparation?: string | null; visit_date?: string; meeting_type?: string; participants?: string; trip_id?: string | null; project_id?: string | null }) {
    const response = await this.api.put<ApiResponse<any>>(`/visits/${visitId}`, data);
    return response.data;
  }

  async getVisits(filters?: { client_id?: string; user_id?: string; status?: string; trip_id?: string }) {
    const response = await this.cachedGet<ApiResponse<any>>('/visits', { params: filters });
    return response.data;
  }

  async getVisit(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/visits/${id}`);
    return response.data;
  }

  async addVisitReport(visitId: string, companyId: string, section: string, content: string) {
    const response = await this.api.post<ApiResponse<any>>(`/visits/${visitId}/reports`, {
      company_id: companyId,
      section,
      content,
    });
    return response.data;
  }

  async updateVisitReport(visitId: string, reportId: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(
      `/visits/${visitId}/reports/${reportId}`,
      data
    );
    return response.data;
  }

  async deleteVisitReport(visitId: string, reportId: string) {
    const response = await this.api.delete<ApiResponse<any>>(
      `/visits/${visitId}/reports/${reportId}`
    );
    return response.data;
  }

  /** Marca/smarca un report come consegnato al cliente (toggle delivered_at) */
  async setReportDelivery(visitId: string, reportId: string, delivered: boolean) {
    const response = await this.api.patch<ApiResponse<any>>(
      `/visits/${visitId}/reports/${reportId}/delivery`,
      { delivered }
    );
    return response.data;
  }

  async canDeleteVisit(visitId: string) {
    const response = await this.api.get<ApiResponse<any>>(
      `/visits/${visitId}/can-delete`
    );
    return response.data;
  }

  async deleteVisit(visitId: string) {
    const response = await this.api.delete<ApiResponse<any>>(
      `/visits/${visitId}`
    );
    return response.data;
  }

  // Visit Direct Attachments
  async uploadVisitDirectAttachment(visitId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/visits/${visitId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }

  async getVisitDirectAttachments(visitId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/visits/${visitId}/attachments`);
    return response.data;
  }

  async downloadVisitDirectAttachment(visitId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/visits/${visitId}/attachments/${attachmentId}/download`);
    return response.data;
  }

  async deleteVisitDirectAttachment(visitId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/visits/${visitId}/attachments/${attachmentId}`);
    return response.data;
  }

  // Showrooms
  async getShowrooms(filters?: { clientId?: string; companyId?: string; status?: string; area?: string; city?: string }) {
    const response = await this.cachedGet<ApiResponse<any>>('/showrooms', { params: filters });
    return response.data;
  }
  async getShowroom(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/showrooms/${id}`);
    return response.data;
  }
  async createShowroom(data: any) {
    const response = await this.api.post<ApiResponse<any>>('/showrooms', data);
    this.memoryCache.clear();
    return response.data;
  }
  async updateShowroom(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/showrooms/${id}`, data);
    this.memoryCache.clear();
    return response.data;
  }
  async deleteShowroom(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/showrooms/${id}`);
    this.memoryCache.clear();
    return response.data;
  }
  // Showroom Albums
  async createShowroomAlbum(showroomId: string, data: { date: string; title?: string; description?: string }) {
    const response = await this.api.post<ApiResponse<any>>(`/showrooms/${showroomId}/albums`, data);
    return response.data;
  }
  async getShowroomAlbums(showroomId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/showrooms/${showroomId}/albums`);
    return response.data;
  }
  async updateShowroomAlbum(showroomId: string, albumId: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/showrooms/${showroomId}/albums/${albumId}`, data);
    return response.data;
  }
  async deleteShowroomAlbum(showroomId: string, albumId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/showrooms/${showroomId}/albums/${albumId}`);
    return response.data;
  }
  // Showroom Photos
  async uploadShowroomPhoto(showroomId: string, albumId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/showrooms/${showroomId}/albums/${albumId}/photos`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }
  async downloadShowroomPhoto(showroomId: string, albumId: string, photoId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/showrooms/${showroomId}/albums/${albumId}/photos/${photoId}/download`);
    return response.data;
  }
  async deleteShowroomPhoto(showroomId: string, albumId: string, photoId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/showrooms/${showroomId}/albums/${albumId}/photos/${photoId}`);
    return response.data;
  }

  // Report File Upload
  async getPresignedUrl(visitId: string, reportId: string, filename: string, fileSize: number, contentType: string = 'application/octet-stream') {
    const response = await this.api.post<ApiResponse<any>>(
      `/visits/${visitId}/reports/${reportId}/upload`,
      { filename, fileSize, contentType }
    );
    return response.data;
  }

  /** Signed, short-lived link to a visit-report attachment (requires sign-in). */
  async getReportAttachmentLink(visitId: string, reportId: string, attachmentId: string, mode: 'preview' | 'download' = 'preview'): Promise<string> {
    const response = await this.api.get<ApiResponse<{ url: string }>>(
      `/visits/${visitId}/reports/${reportId}/attachments/${attachmentId}/${mode}`
    );
    return (response.data as any)?.data?.url;
  }

  async getAttachmentDownloadUrl(visitId: string, reportId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<any>>(
      `/visits/${visitId}/reports/${reportId}/attachments/${attachmentId}/download`
    );
    return response.data;
  }

  async deleteAttachment(visitId: string, reportId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(
      `/visits/${visitId}/reports/${reportId}/attachments/${attachmentId}`
    );
    return response.data;
  }

  // Todos
  async createTodo(title: string, clientId: string, companyId: string, assignedToUserId: string, dueDate?: string, visitReportId?: string, claimId?: string, visitId?: string, companyVisitId?: string, priority?: number, opportunityId?: string, category?: string, description?: string, sourceEmailId?: string, extra?: { reminderAt?: string | null; calendarId?: string | null }) {
    const response = await this.api.post<ApiResponse<any>>('/todos', {
      ...(extra || {}),
      title,
      description,
      clientId,
      companyId,
      assignedToUserId,
      dueDate,
      visitReportId,
      claimId,
      visitId,
      companyVisitId,
      priority,
      opportunityId,
      category,
      sourceEmailId,
    });
    this.memoryCache.clear();
    return response.data;
  }

  /** Saves the email an Outlook-button task comes from; returns its id (pass it to createTodo as sourceEmailId). */
  async saveSourceEmail(mail: { subject: string; from_address: string; sent_at: string; body: string; web_link: string }): Promise<string | undefined> {
    const response = await this.api.post<ApiResponse<{ id: string }>>('/email-tasks/source-emails', mail);
    return response.data?.data?.id;
  }

  /** Link to open a task's original email in Outlook on the web: { url } or { reason }. */
  async getSourceEmailOutlookLink(id: string): Promise<{ url?: string; reason?: string }> {
    const response = await this.api.get<ApiResponse<{ url?: string; reason?: string }>>(`/email-tasks/source-emails/${id}/outlook-link`, { timeout: 30000 });
    return response.data?.data || { reason: 'error' };
  }

  /** The original email of a task (subject, sender, date, text, Outlook link). */
  async getSourceEmail(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/email-tasks/source-emails/${id}`);
    return response.data;
  }

  async getTodos(filters?: { status?: string; clientId?: string; companyId?: string; assignedToUserId?: string; overdue?: boolean; thisWeek?: boolean; next7Days?: boolean; priority?: number; sortBy?: string; category?: string }) {
    const response = await this.cachedGet<ApiResponse<any>>('/todos', { params: filters });
    return response.data;
  }

  async getMyTodos(filters?: { status?: string; clientId?: string; companyId?: string; overdue?: boolean; thisWeek?: boolean; next7Days?: boolean; priority?: number; sortBy?: string; category?: string }) {
    const response = await this.cachedGet<ApiResponse<any>>('/todos/my', { params: filters });
    return response.data;
  }

  async getTodoById(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/todos/${id}`);
    return response.data;
  }

  async updateTodo(id: string, data: { title?: string; description?: string; status?: string; dueDate?: string | null; assignedToUserId?: string; clientId?: string; companyId?: string; priority?: number; category?: string; reminderAt?: string | null; calendarId?: string | null }) {
    const response = await this.api.put<ApiResponse<any>>(`/todos/${id}`, data);
    this.memoryCache.clear();
    return response.data;
  }

  async deleteTodo(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/todos/${id}`);
    this.memoryCache.clear();
    return response.data;
  }

  /**
   * Outlook panel: the AI reads the email and proposes a summary and the Attività to create.
   * Plain fetch on purpose: it can take ~30 s (axios here stops at 8 s) and must never be queued offline.
   */
  async getEmailDrafts(): Promise<any[]> {
    const r = await this.api.get<ApiResponse<any[]>>('/email-tasks/drafts');
    return r.data.data || [];
  }

  async getEmailDraft(id: string): Promise<any> {
    const r = await this.api.get<ApiResponse<any>>(`/email-tasks/drafts/${id}`);
    return r.data.data;
  }

  // fetch, not axios: the axios instance would queue a timed-out POST offline and create the tasks twice
  // ---- Google Calendar (Profilo and Da Fare form) ----
  async googleStatus(): Promise<{ configured: boolean; connected: boolean; email: string | null }> {
    const r = await this.api.get<ApiResponse<any>>('/google/status');
    return r.data.data;
  }
  async googleConnectUrl(back: string): Promise<string> {
    const r = await this.api.get<ApiResponse<{ url: string }>>('/google/connect', { params: { back } });
    return r.data.data!.url;
  }
  async googleDisconnect(): Promise<void> {
    await this.api.post('/google/disconnect', {});
  }
  async googleCalendars(): Promise<{ id: string; name: string; primary: boolean; color: string | null }[]> {
    const r = await this.api.get<ApiResponse<any[]>>('/google/calendars');
    return r.data.data || [];
  }

  /** Open Da Fare the user can add an email to, as a sviluppo */
  async getOpenTodosForEmail(): Promise<{ id: string; title: string; client: string | null; company: string | null; assignee: string | null }[]> {
    const response = await this.api.get<ApiResponse<any[]>>('/email-tasks/open-todos');
    return response.data.data || [];
  }

  async confirmEmailDraft(id: string, tasks: any[], withAttachments: boolean): Promise<{ id: string; title: string; update?: boolean }[]> {
    const token = localStorage.getItem('token');
    const r = await fetch(`${API_BASE_URL}/email-tasks/drafts/${id}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ tasks, withAttachments }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.success) throw new Error(j.error || `HTTP ${r.status}`);
    return j.data?.created || [];
  }

  async discardEmailDraft(id: string): Promise<void> {
    await this.api.post(`/email-tasks/drafts/${id}/discard`, {});
  }

  async getInboundEmailInfo(): Promise<{ address: string | null; generic?: string | null }> {
    const response = await this.api.get<ApiResponse<{ address: string | null; generic?: string | null }>>('/email-tasks/inbound-info');
    return response.data.data || { address: null };
  }

  async suggestTasksFromEmail(email: { subject: string; from: string; received: string; body: string; lang: string }) {
    const token = localStorage.getItem('token');
    const r = await fetch(`${API_BASE_URL}/email-tasks/suggest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(email),
    });
    const json = await r.json().catch(() => ({}));
    if (!r.ok || !json?.success) throw new Error(json?.error || `HTTP ${r.status}`);
    return json.data as {
      summary: string;
      tasks: { title: string; description: string; due_date: string | null; priority: number; client_id: string | null; company_id: string | null; assigned_to_user_id: string | null; existing_todo_id?: string | null }[];
    };
  }

  // Todo Attachments
  async uploadTodoAttachment(todoId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/todos/${todoId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }

  async getTodoAttachments(todoId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/todos/${todoId}/attachments`);
    return response.data;
  }

  async downloadTodoAttachment(todoId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/todos/${todoId}/attachments/${attachmentId}/download`);
    return response.data;
  }

  async deleteTodoAttachment(todoId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/todos/${todoId}/attachments/${attachmentId}`);
    return response.data;
  }

  // Todo sviluppi (dated updates)
  async getTodoUpdates(todoId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/todos/${todoId}/updates`);
    return response.data;
  }

  async addTodoUpdate(todoId: string, data: { date: string; text: string }) {
    const response = await this.api.post<ApiResponse<any>>(`/todos/${todoId}/updates`, data);
    this.memoryCache.clear();
    return response.data;
  }

  async editTodoUpdate(todoId: string, updateId: string, data: { date: string; text: string }) {
    const response = await this.api.put<ApiResponse<any>>(`/todos/${todoId}/updates/${updateId}`, data);
    this.memoryCache.clear();
    return response.data;
  }

  async deleteTodoUpdate(todoId: string, updateId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/todos/${todoId}/updates/${updateId}`);
    this.memoryCache.clear();
    return response.data;
  }

  async getTodosByClaimId(claimId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/todos/by-claim/${claimId}`);
    return response.data;
  }

  // Claims
  async createClaim(data: { client_id: string; company_id: string; date: string; comments?: string; status?: string }) {
    const response = await this.api.post<ApiResponse<any>>('/claims', data);
    return response.data;
  }

  async getClaims(filters?: { client_id?: string; company_id?: string; status?: string }) {
    const response = await this.api.get<ApiResponse<any>>('/claims', { params: filters });
    return response.data;
  }

  async getClaimById(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/claims/${id}`);
    return response.data;
  }

  async updateClaim(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/claims/${id}`, data);
    return response.data;
  }

  async deleteClaim(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/claims/${id}`);
    return response.data;
  }

  async addClaimMovement(claimId: string, data: { date: string; action: string }) {
    const response = await this.api.post<ApiResponse<any>>(`/claims/${claimId}/movements`, data);
    return response.data;
  }

  async updateClaimMovement(claimId: string, movementId: string, data: { date?: string; action?: string }) {
    const response = await this.api.put<ApiResponse<any>>(`/claims/${claimId}/movements/${movementId}`, data);
    return response.data;
  }

  async deleteClaimMovement(claimId: string, movementId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/claims/${claimId}/movements/${movementId}`);
    return response.data;
  }

  async uploadClaimMovementAttachment(claimId: string, movementId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/claims/${claimId}/movements/${movementId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }

  async downloadClaimMovementAttachment(claimId: string, movementId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/claims/${claimId}/movements/${movementId}/attachments/${attachmentId}/download`);
    return response.data;
  }

  async deleteClaimMovementAttachment(claimId: string, movementId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/claims/${claimId}/movements/${movementId}/attachments/${attachmentId}`);
    return response.data;
  }

  // Company Visits
  async createCompanyVisit(data: { companyId: string; date: string; subject: string; report?: string; preparation?: string; participantsUserIds?: string[]; participantsExternal?: string; status?: string; meeting_type?: string; zone?: string }) {
    const response = await this.api.post<ApiResponse<any>>('/company-visits', data);
    return response.data;
  }

  async getCompanyVisits(filters?: { companyId?: string; companyIds?: string[]; status?: string; country?: string }) {
    const params: any = { ...filters };
    if (params.companyIds && params.companyIds.length > 0) {
      params.companyIds = params.companyIds.join(',');
      delete params.companyId;
    }
    const response = await this.api.get<ApiResponse<any>>('/company-visits', { params });
    return response.data;
  }

  async getCompanyVisitById(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/company-visits/${id}`);
    return response.data;
  }

  async updateCompanyVisit(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/company-visits/${id}`, data);
    return response.data;
  }

  async deleteCompanyVisit(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/company-visits/${id}`);
    return response.data;
  }

  async uploadCompanyVisitAttachment(visitId: string, file: File, attachmentType: string = 'post_visit') {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('attachment_type', attachmentType);
    const response = await this.api.post<ApiResponse<any>>(`/company-visits/${visitId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }

  async getCompanyVisitAttachments(visitId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/company-visits/${visitId}/attachments`);
    return response.data;
  }

  async downloadCompanyVisitAttachment(visitId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/company-visits/${visitId}/attachments/${attachmentId}/download`);
    return response.data;
  }

  /** Signed, short-lived link to a supplier-meeting attachment (requires sign-in). */
  async getCompanyVisitAttachmentLink(visitId: string, attachmentId: string, mode: 'preview' | 'download' = 'preview'): Promise<string> {
    const response = await this.api.get<ApiResponse<{ url: string }>>(`/company-visits/${visitId}/attachments/${attachmentId}/${mode}`);
    return (response.data as any)?.data?.url;
  }

  async previewCompanyVisitAttachment(visitId: string, attachmentId: string): Promise<string> {
    return this.getCompanyVisitAttachmentLink(visitId, attachmentId, 'preview');
  }

  async deleteCompanyVisitAttachment(visitId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/company-visits/${visitId}/attachments/${attachmentId}`);
    return response.data;
  }

  async getTodosByCompanyVisitId(companyVisitId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/todos/by-company-visit/${companyVisitId}`);
    return response.data;
  }

  // Customer Orders
  async createOrder(data: {
    visit_id: string;
    supplier_id: string;
    supplier_name: string;
    client_id: string;
    client_name: string;
    order_date: string;
    payment_method?: string;
    notes?: string;
    items?: any[];
  }) {
    const response = await this.api.post<ApiResponse<any>>('/orders', data);
    this.memoryCache.clear();
    return response.data;
  }

  async getOrders(filters?: { visit_id?: string; client_id?: string; status?: string }) {
    const response = await this.cachedGet<ApiResponse<any>>('/orders', { params: filters });
    return response.data;
  }

  async getOrderById(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/orders/${id}`);
    return response.data;
  }

  async updateOrder(id: string, data: { order_date?: string; payment_method?: string; notes?: string; status?: string }) {
    const response = await this.api.put<ApiResponse<any>>(`/orders/${id}`, data);
    this.memoryCache.clear();
    return response.data;
  }

  async deleteOrder(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/orders/${id}`);
    this.memoryCache.clear();
    return response.data;
  }

  async addOrderItem(orderId: string, data: {
    article_code: string;
    description: string;
    format?: string;
    unit_of_measure: string;
    quantity: number;
    unit_price: number;
    discount?: number;
  }) {
    const response = await this.api.post<ApiResponse<any>>(`/orders/${orderId}/items`, data);
    return response.data;
  }

  async updateOrderItem(orderId: string, itemId: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/orders/${orderId}/items/${itemId}`, data);
    return response.data;
  }

  async deleteOrderItem(orderId: string, itemId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/orders/${orderId}/items/${itemId}`);
    return response.data;
  }

  async reorderOrderItems(orderId: string, items: { id: string; sort_order: number }[]) {
    const response = await this.api.put<ApiResponse<any>>(`/orders/${orderId}/items/reorder`, { items });
    return response.data;
  }

  async getOrdersByVisit(visitId: string) {
    const response = await this.api.get<ApiResponse<any>>('/orders', { params: { visit_id: visitId } });
    return response.data;
  }

  async getOrdersStats(visitId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/orders/visit/${visitId}/stats`);
    return response.data;
  }

  // Email PDF for a visit (whole visit or a single section)
  async exportCompanyVisitPdf(companyVisitId: string) {
    const response = await this.api.get(`/company-visits/${companyVisitId}/pdf`, {
      responseType: 'blob',
      timeout: 120000,
    });
    return response.data as Blob;
  }

  async exportVisitEmailPdf(visitId: string, reportId?: string) {
    try {
      const response = await this.api.get(`/visits/${visitId}/email-pdf`, {
        params: reportId ? { reportId } : undefined,
        responseType: 'blob',
        timeout: 120000, // 2 minutes — S3 downloads + PDF generation can be slow
      });
      return response.data as Blob;
    } catch (err: any) {
      // When responseType is 'blob' and the server returns an error JSON,
      // axios wraps the body as a Blob. Extract the real message so the
      // UI can show it instead of the generic "Request failed" string.
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await (err.response.data as Blob).text();
          const parsed = JSON.parse(text);
          throw new Error(parsed?.error || parsed?.message || text);
        } catch (parseErr: any) {
          if (parseErr?.message && parseErr.message !== err.message) throw parseErr;
        }
      }
      throw err;
    }
  }

  // Export Orders
  async exportOrderPdf(orderId: string) {
    const response = await this.api.get(`/orders/${orderId}/export-pdf`, {
      responseType: 'blob',
    });
    return response.data;
  }

  async exportOrderExcel(orderId: string) {
    const response = await this.api.get(`/orders/${orderId}/export-excel`, {
      responseType: 'blob',
    });
    return response.data;
  }

  async exportVisitOrdersPdf(visitId: string) {
    const response = await this.api.get(`/orders/visit/${visitId}/export-pdf`, {
      responseType: 'blob',
    });
    return response.data;
  }

  async exportVisitOrdersExcel(visitId: string) {
    const response = await this.api.get(`/orders/visit/${visitId}/export-excel`, {
      responseType: 'blob',
    });
    return response.data;
  }

  // ---- Report Exports ----

  async exportVisitsPdf(filters: any = {}) {
    const response = await this.api.post('/visits/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportVisitsExcel(filters: any = {}) {
    const response = await this.api.post('/visits/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportClientsPdf(filters: any = {}) {
    const response = await this.api.post('/clients/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportClientsExcel(filters: any = {}) {
    const response = await this.api.post('/clients/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportShowroomsPdf(filters: any = {}) {
    const response = await this.api.post('/showrooms/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportShowroomsExcel(filters: any = {}) {
    const response = await this.api.post('/showrooms/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportProjectsPdf(filters: any = {}) {
    const response = await this.api.post('/projects/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportProjectsExcel(filters: any = {}) {
    const response = await this.api.post('/projects/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportClaimsPdf(filters: any = {}) {
    const response = await this.api.post('/claims/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportClaimsExcel(filters: any = {}) {
    const response = await this.api.post('/claims/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportFilteredOrdersPdf(filters: any = {}) {
    const response = await this.api.post('/orders/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportFilteredOrdersExcel(filters: any = {}) {
    const response = await this.api.post('/orders/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportCompanyVisitsPdf(filters: any = {}) {
    const response = await this.api.post('/company-visits/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportCompanyVisitsExcel(filters: any = {}) {
    const response = await this.api.post('/company-visits/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportTasksPdf(filters: any = {}) {
    const response = await this.api.post('/todos/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportTasksExcel(filters: any = {}) {
    const response = await this.api.post('/todos/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  // ---- Offers ----
  async getOffers(filters?: any) {
    const params = new URLSearchParams();
    if (filters?.client_id) params.append('client_id', filters.client_id);
    if (filters?.company_id) params.append('company_id', filters.company_id);
    if (filters?.status) params.append('status', filters.status);
    if (filters?.visit_id) params.append('visit_id', filters.visit_id);
    if (filters?.project_id) params.append('project_id', filters.project_id);
    if (filters?.company_visit_id) params.append('company_visit_id', filters.company_visit_id);
    const qs = params.toString();
    const response = await this.api.get<ApiResponse<any>>(`/offers${qs ? `?${qs}` : ''}`);
    return response.data;
  }

  async getOffer(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/offers/${id}`);
    return response.data;
  }

  async createOffer(data: any) {
    const response = await this.api.post<ApiResponse<any>>('/offers', data);
    return response.data;
  }

  async updateOffer(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/offers/${id}`, data);
    return response.data;
  }

  async deleteOffer(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/offers/${id}`);
    return response.data;
  }

  // Offer Items
  async addOfferItem(offerId: string, data: any) {
    const response = await this.api.post<ApiResponse<any>>(`/offers/${offerId}/items`, data);
    return response.data;
  }

  async updateOfferItem(offerId: string, itemId: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/offers/${offerId}/items/${itemId}`, data);
    return response.data;
  }

  async deleteOfferItem(offerId: string, itemId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/offers/${offerId}/items/${itemId}`);
    return response.data;
  }

  // Offer Attachments
  async uploadOfferAttachment(offerId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/offers/${offerId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }

  async downloadOfferAttachment(offerId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/offers/${offerId}/attachments/${attachmentId}/download`);
    return response.data;
  }

  async deleteOfferAttachment(offerId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/offers/${offerId}/attachments/${attachmentId}`);
    return response.data;
  }

  // Offer Item Attachments
  async uploadOfferItemAttachment(offerId: string, itemId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/offers/${offerId}/items/${itemId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }

  async downloadOfferItemAttachment(offerId: string, itemId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/offers/${offerId}/items/${itemId}/attachments/${attachmentId}/download`);
    return response.data;
  }

  async deleteOfferItemAttachment(offerId: string, itemId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/offers/${offerId}/items/${itemId}/attachments/${attachmentId}`);
    return response.data;
  }

  // Offer Exports
  async exportOffersPdf(filters: any = {}) {
    const response = await this.api.post('/offers/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportOffersExcel(filters: any = {}) {
    const response = await this.api.post('/offers/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  // Users Management
  async createUser(email: string, name: string, password: string, role: string = 'sales_rep', company_id?: string) {
    const response = await this.api.post<ApiResponse<any>>('/admin/users', {
      email,
      name,
      password,
      role,
      company_id,
    });
    return response.data;
  }

  async getUsers(filters?: { role?: string; company_id?: string }) {
    const response = await this.cachedGet<ApiResponse<any>>('/admin/users', { params: filters });
    return response.data;
  }

  async getUserById(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/admin/users/${id}`);
    return response.data;
  }

  async updateUser(id: string, data: { name?: string; email?: string; role?: string; company_id?: string }) {
    const response = await this.api.put<ApiResponse<any>>(`/admin/users/${id}`, data);
    return response.data;
  }

  async changeUserPassword(id: string, newPassword: string) {
    const response = await this.api.patch<ApiResponse<any>>(`/admin/users/${id}/password`, { newPassword });
    return response.data;
  }

  async toggleRevenueAccess(userId: string, canViewRevenue: boolean) {
    const response = await this.api.put<ApiResponse<any>>(`/admin/users/${userId}/revenue-access`, { can_view_revenue: canViewRevenue });
    return response.data;
  }

  async deleteUser(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/admin/users/${id}`);
    return response.data;
  }

  // ---- Profile (self-service) ----
  async getProfile() {
    const response = await this.api.get<ApiResponse<any>>('/auth/me');
    return response.data;
  }

  async updateProfile(data: { name?: string; language?: string }) {
    const response = await this.api.put<ApiResponse<any>>('/auth/profile', data);
    return response.data;
  }

  async changeMyPassword(currentPassword: string, newPassword: string) {
    const response = await this.api.patch<ApiResponse<any>>('/auth/password', { currentPassword, newPassword });
    return response.data;
  }

  // ---- Permissions ----
  async getPermissions(userId?: string) {
    const params = userId ? { userId } : undefined;
    const response = await this.api.get<ApiResponse<any>>('/admin/permissions', { params });
    return response.data;
  }

  async assignPermission(userId: string, clientId: string, companyId: string, flags?: { can_view?: boolean; can_create?: boolean; can_edit?: boolean }) {
    const response = await this.api.post<ApiResponse<any>>('/admin/permissions', {
      userId, clientId, companyId,
      can_view: flags?.can_view !== false,
      can_create: flags?.can_create === true,
      can_edit: flags?.can_edit === true,
    });
    return response.data;
  }

  async updatePermission(permissionId: string, flags: { can_view?: boolean; can_create?: boolean; can_edit?: boolean }) {
    const response = await this.api.put<ApiResponse<any>>(`/admin/permissions/${permissionId}`, flags);
    return response.data;
  }

  async revokePermission(permissionId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/admin/permissions/${permissionId}`);
    return response.data;
  }

  // ==================== Invoices ====================

  async createManualInvoice(data: { company_id: string; client_id?: string | null; invoice_number: string; invoice_date?: string | null; currency?: string; notes?: string; price_type?: string }) {
    const response = await this.api.post<ApiResponse<any>>('/invoices/manual', data);
    return response.data;
  }

  async uploadInvoice(file: File, companyId: string, clientId?: string, priceType?: string) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('company_id', companyId);
    if (clientId) formData.append('client_id', clientId);
    if (priceType) formData.append('price_type', priceType);
    const response = await this.api.post<ApiResponse<any>>('/invoices', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
    return response.data;
  }

  async getInvoices(filters?: { company_id?: string; client_id?: string; status?: string; start_date?: string; end_date?: string; to_verify?: boolean; page?: number; limit?: number }) {
    const response = await this.api.get<ApiResponse<any>>('/invoices', { params: filters });
    return response.data;
  }

  async getInvoice(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/invoices/${id}`);
    return response.data;
  }

  async deleteInvoice(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/invoices/${id}`);
    return response.data;
  }

  async reprocessInvoice(id: string) {
    const response = await this.api.post<ApiResponse<any>>(`/invoices/${id}/reprocess`);
    return response.data;
  }

  async getInvoiceStats(filters?: { company_id?: string; company_ids?: string; client_id?: string; country?: string; start_date?: string; end_date?: string }) {
    const response = await this.api.get<ApiResponse<any>>('/invoices/stats', { params: filters });
    return response.data;
  }

  async askInvoiceQuestion(question: string) {
    const response = await this.api.post<ApiResponse<any>>('/invoices/ask', { question });
    return response.data;
  }

  async getInvoiceDownloadUrl(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/invoices/${id}/download`);
    return response.data;
  }

  // ---- Commissions ----
  async getCommissionRates(companyId?: string) {
    const params = companyId ? `?company_id=${companyId}` : '';
    const response = await this.api.get<ApiResponse<any>>(`/commissions/rates${params}`);
    return response.data;
  }
  async upsertCommissionRate(data: any) {
    const response = await this.api.post<ApiResponse<any>>('/commissions/rates', data);
    return response.data;
  }
  async getCommissionSchedules() {
    const response = await this.api.get<ApiResponse<any>>('/commissions/schedules');
    return response.data;
  }
  async getCommissionSchedule(companyId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/commissions/schedules/${companyId}`);
    return response.data;
  }
  async saveCommissionSchedule(companyId: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/commissions/schedules/${companyId}`, data);
    return response.data;
  }
  async deleteCommissionSchedule(companyId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/commissions/schedules/${companyId}`);
    return response.data;
  }
  async getCommissionScheduleArticles(companyId: string, params: { search?: string; only_sold?: boolean; category?: string; page?: number; limit?: number }) {
    const q = new URLSearchParams();
    if (params.search) q.set('search', params.search);
    if (params.only_sold) q.set('only_sold', 'true');
    if (params.category) q.set('category', params.category);
    if (params.page) q.set('page', String(params.page));
    if (params.limit) q.set('limit', String(params.limit));
    const response = await this.api.get<ApiResponse<any>>(`/commissions/schedules/${companyId}/articles?${q.toString()}`);
    return response.data;
  }
  async setArticleCommissionCategory(articleId: string, categoryId: string | null) {
    const response = await this.api.put<ApiResponse<any>>(`/commissions/schedules/articles/${articleId}/category`, { category_id: categoryId });
    return response.data;
  }
  async setCommissionCountryExtra(invoiceId: string, value: string | null) {
    const response = await this.api.put<ApiResponse<any>>(`/commissions/invoices/${invoiceId}/country-extra`, { value });
    return response.data;
  }
  async recalculateCompanyCommissions(companyId: string) {
    const response = await this.api.post<ApiResponse<any>>(`/commissions/schedules/${companyId}/recalculate`);
    return response.data;
  }
  async deleteCommissionRate(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/commissions/rates/${id}`);
    return response.data;
  }
  async getSubAgents() {
    const response = await this.api.get<ApiResponse<any>>('/commissions/sub-agents');
    return response.data;
  }
  async createSubAgent(data: any) {
    const response = await this.api.post<ApiResponse<any>>('/commissions/sub-agents', data);
    return response.data;
  }
  async updateSubAgent(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/commissions/sub-agents/${id}`, data);
    return response.data;
  }
  async deleteSubAgent(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/commissions/sub-agents/${id}`);
    return response.data;
  }
  async getSubAgentRates(subAgentId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/commissions/sub-agents/${subAgentId}/rates`);
    return response.data;
  }
  async upsertSubAgentRate(subAgentId: string, data: any) {
    const response = await this.api.post<ApiResponse<any>>(`/commissions/sub-agents/${subAgentId}/rates`, data);
    return response.data;
  }
  async deleteSubAgentRate(rateId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/commissions/sub-agents/rates/${rateId}`);
    return response.data;
  }
  async getInvoiceCommissions(filters?: any) {
    const params = new URLSearchParams();
    if (filters?.company_id) params.set('company_id', filters.company_id);
    if (filters?.client_id) params.set('client_id', filters.client_id);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.start_date) params.set('start_date', filters.start_date);
    if (filters?.end_date) params.set('end_date', filters.end_date);
    const q = params.toString() ? `?${params.toString()}` : '';
    const response = await this.api.get<ApiResponse<any>>(`/commissions/invoices${q}`);
    return response.data;
  }
  async getInvoiceCommission(invoiceId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/commissions/invoices/${invoiceId}`);
    return response.data;
  }
  async overrideCommission(invoiceId: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/commissions/invoices/${invoiceId}/override`, data);
    return response.data;
  }
  async updateCommissionStatus(invoiceId: string, status: string) {
    const response = await this.api.put<ApiResponse<any>>(`/commissions/invoices/${invoiceId}/status`, { status });
    return response.data;
  }
  async recalculateCommission(invoiceId: string) {
    const response = await this.api.post<ApiResponse<any>>(`/commissions/invoices/${invoiceId}/recalculate`);
    return response.data;
  }
  async recalculateAllCommissions() {
    const response = await this.api.post<ApiResponse<any>>('/commissions/recalculate-all');
    return response.data;
  }
  async getCommissionStats(filters?: any) {
    const params = new URLSearchParams();
    if (filters?.company_id) params.set('company_id', filters.company_id);
    if (filters?.start_date) params.set('start_date', filters.start_date);
    if (filters?.end_date) params.set('end_date', filters.end_date);
    const q = params.toString() ? `?${params.toString()}` : '';
    const response = await this.api.get<ApiResponse<any>>(`/commissions/stats${q}`);
    return response.data;
  }

  async getExpenseAllocation(filters?: any) {
    const params = new URLSearchParams();
    if (filters?.company_id) params.set('company_id', filters.company_id);
    if (filters?.company_ids) params.set('company_ids', filters.company_ids);
    if (filters?.start_date) params.set('start_date', filters.start_date);
    if (filters?.end_date) params.set('end_date', filters.end_date);
    const q = params.toString() ? `?${params.toString()}` : '';
    const response = await this.api.get<ApiResponse<any>>(`/commissions/expense-allocation${q}`);
    return response.data;
  }

  // Line item editing
  async updateInvoiceLineItem(invoiceId: string, itemId: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/invoices/${invoiceId}/items/${itemId}`, data);
    return response.data;
  }
  async addInvoiceLineItem(invoiceId: string, data: any) {
    const response = await this.api.post<ApiResponse<any>>(`/invoices/${invoiceId}/items`, data);
    return response.data;
  }
  async deleteInvoiceLineItem(invoiceId: string, itemId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/invoices/${invoiceId}/items/${itemId}`);
    return response.data;
  }
  async matchInvoiceClient(invoiceId: string) {
    const response = await this.api.post<ApiResponse<any>>(`/invoices/${invoiceId}/match-client`);
    return response.data;
  }

  async updateInvoiceClient(invoiceId: string, clientId: string | null) {
    const response = await this.api.put<ApiResponse<any>>(`/invoices/${invoiceId}/client`, { client_id: clientId });
    return response.data;
  }

  /** Kind of price of the whole invoice; lines without their own type follow it. */
  async updateInvoicePriceType(invoiceId: string, priceType: string | null) {
    const response = await this.api.put<ApiResponse<any>>(`/invoices/${invoiceId}/price-type`, { price_type: priceType });
    return response.data;
  }

  async updateInvoiceTotal(invoiceId: string, total: number) {
    const response = await this.api.put<ApiResponse<any>>(`/invoices/${invoiceId}/total`, { total });
    return response.data;
  }

  // ==================== Price lists (listini) and articles ====================

  async getPriceLists(companyId?: string) {
    const response = await this.api.get<ApiResponse<any>>('/price-lists', { params: companyId ? { company_id: companyId } : {} });
    return response.data;
  }

  async getLastPriceListMapping(companyId: string) {
    const response = await this.api.get<ApiResponse<any>>('/price-lists/last-mapping', { params: { company_id: companyId } });
    return response.data;
  }

  /** Reads the file on the server and shows what would be imported; saves nothing. */
  async previewPriceList(file: File, options: { sheet?: string; mapping?: any; previous?: any; company_id?: string } = {}) {
    const formData = new FormData();
    formData.append('file', file);
    if (options.company_id) formData.append('company_id', options.company_id);
    if (options.sheet) formData.append('sheet', options.sheet);
    if (options.mapping) formData.append('mapping', JSON.stringify(options.mapping));
    if (options.previous) formData.append('previous', JSON.stringify(options.previous));
    const response = await this.api.post<ApiResponse<any>>('/price-lists/preview', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
    return response.data;
  }

  async importPriceList(file: File, data: { company_id: string; name?: string; valid_from?: string; notes?: string; mapping?: any; use_ai?: boolean }) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('company_id', data.company_id);
    if (data.name) formData.append('name', data.name);
    if (data.valid_from) formData.append('valid_from', data.valid_from);
    if (data.notes) formData.append('notes', data.notes);
    if (data.mapping) formData.append('mapping', JSON.stringify(data.mapping));
    if (data.use_ai) formData.append('use_ai', 'true');
    const response = await this.api.post<ApiResponse<any>>('/price-lists', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 300000, // large lists (20.000+ rows) take a few seconds, uploads on slow lines longer
    });
    return response.data;
  }

  async updatePriceList(id: string, data: { name?: string; valid_from?: string | null; notes?: string | null }) {
    const response = await this.api.put<ApiResponse<any>>(`/price-lists/${id}`, data, { timeout: 120000 });
    return response.data;
  }

  async deletePriceList(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/price-lists/${id}`, { timeout: 120000 });
    return response.data;
  }

  async getPriceListDownloadUrl(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/price-lists/${id}/download`);
    return response.data;
  }

  async getArticles(params: { company_id?: string; company_ids?: string; client_id?: string; start_date?: string; end_date?: string; search?: string; code?: string; description?: string; only_sold?: boolean; sort?: string; page?: number; limit?: number }) {
    const response = await this.api.get<ApiResponse<any>>('/articles', { params, timeout: 30000 });
    return response.data;
  }

  async getArticlesSummary(params: { company_id?: string; company_ids?: string; client_id?: string; start_date?: string; end_date?: string }) {
    const response = await this.api.get<ApiResponse<any>>('/articles/summary', { params, timeout: 30000 });
    return response.data;
  }

  async getArticle(id: string, params: { client_id?: string; start_date?: string; end_date?: string } = {}) {
    const response = await this.api.get<ApiResponse<any>>(`/articles/${id}`, { params, timeout: 30000 });
    return response.data;
  }

  async getUnmatchedArticleCodes(params: { company_id?: string; company_ids?: string; client_id?: string; start_date?: string; end_date?: string }) {
    const response = await this.api.get<ApiResponse<any>>('/articles/unmatched', { params, timeout: 30000 });
    return response.data;
  }

  async linkArticleCode(data: { company_id: string; code: string; article_id: string }) {
    const response = await this.api.post<ApiResponse<any>>('/articles/link-code', data, { timeout: 60000 });
    return response.data;
  }

  async unlinkArticleCode(articleId: string, code: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/articles/${articleId}/aliases/${encodeURIComponent(code)}`, { timeout: 60000 });
    return response.data;
  }

  async createManualArticle(data: { company_id: string; code: string; description?: string | null; unit?: string | null; discontinued?: boolean; replaced_by_id?: string | null }) {
    const response = await this.api.post<ApiResponse<any>>('/articles/manual', data, { timeout: 60000 });
    return response.data;
  }

  async lookupArticles(companyId: string, q: string) {
    const response = await this.api.get<ApiResponse<any>>('/articles/lookup', { params: { company_id: companyId, q } });
    return response.data;
  }

  /** Reads the supplier's elimination list (PDF, e-mail file or pasted text): returns the codes found, saves nothing */
  async extractArticleEliminations(companyId: string, file: File | null, text: string) {
    const fd = new FormData();
    fd.append('company_id', companyId);
    if (file) fd.append('file', file);
    if (text) fd.append('text', text);
    const response = await this.api.post<ApiResponse<any>>('/articles/eliminations/extract', fd, {
      headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180000,
    });
    return response.data;
  }

  async bulkArticleLifecycle(data: { company_id: string; codes: string; status: string; year: number | null }) {
    const response = await this.api.post<ApiResponse<any>>('/articles/lifecycle', data, { timeout: 60000 });
    return response.data;
  }

  async updateArticleStatus(id: string, data: { discontinued?: boolean; replaced_by_id?: string | null; lifecycle_status?: string; elimination_year?: number | null; on_request_note?: string | null }) {
    const response = await this.api.patch<ApiResponse<any>>(`/articles/${id}`, data);
    return response.data;
  }

  async deleteManualArticle(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/articles/${id}`, { timeout: 60000 });
    return response.data;
  }

  // ==================== Prezzi clienti ====================

  async getCustomerPriceOverview() {
    const response = await this.api.get<ApiResponse<any>>('/customer-prices', { timeout: 30000 });
    return response.data;
  }

  async searchCustomerPrices(params: { q?: string; company_id?: string; client_id?: string; kind?: string; limit?: number }) {
    const response = await this.api.get<ApiResponse<any>>('/customer-prices/search', { params, timeout: 30000 });
    return response.data;
  }

  async getCustomerPriceCard(clientId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/customer-prices/clients/${clientId}`, { timeout: 30000 });
    return response.data;
  }

  /** Reads the client's Excel file and shows what would be imported; saves nothing. */
  async previewCustomerPriceImport(clientId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/customer-prices/clients/${clientId}/import/preview`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000,
    });
    return response.data;
  }

  async importCustomerPrices(clientId: string, file: File, options: { sheets?: string[]; replace?: boolean; supplier_map?: Record<string, string | null> }) {
    const formData = new FormData();
    formData.append('file', file);
    if (options.sheets) formData.append('sheets', JSON.stringify(options.sheets));
    if (options.replace === false) formData.append('replace', 'false');
    if (options.supplier_map) formData.append('supplier_map', JSON.stringify(options.supplier_map));
    const response = await this.api.post<ApiResponse<any>>(`/customer-prices/clients/${clientId}/import`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' }, timeout: 300000,
    });
    return response.data;
  }

  async deleteCustomerPriceImport(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/customer-prices/imports/${id}`, { timeout: 60000 });
    return response.data;
  }

  /** Client retail price list: confirm a newer invoiced price, or keep the current one. */
  async confirmCustomerListPrice(clientId: string, data: { company_id: string; article_key: string; price: number; date?: string | null; invoice_id?: string | null; invoice_number?: string | null }) {
    const response = await this.api.post<ApiResponse<any>>(`/customer-prices/clients/${clientId}/list-prices/confirm`, data);
    return response.data;
  }

  async ignoreCustomerListPrice(clientId: string, data: { company_id: string; article_key: string; until?: string | null }) {
    const response = await this.api.post<ApiResponse<any>>(`/customer-prices/clients/${clientId}/list-prices/ignore`, data);
    return response.data;
  }

  async saveCustomerPriceItem(clientId: string, data: any, id?: string) {
    const response = id
      ? await this.api.put<ApiResponse<any>>(`/customer-prices/items/${id}`, data)
      : await this.api.post<ApiResponse<any>>(`/customer-prices/clients/${clientId}/items`, data);
    return response.data;
  }

  async deleteCustomerPriceItem(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/customer-prices/items/${id}`);
    return response.data;
  }

  async saveCustomerPriceNote(clientId: string, data: any, id?: string) {
    const response = id
      ? await this.api.put<ApiResponse<any>>(`/customer-prices/notes/${id}`, data)
      : await this.api.post<ApiResponse<any>>(`/customer-prices/clients/${clientId}/notes`, data);
    return response.data;
  }

  async deleteCustomerPriceNote(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/customer-prices/notes/${id}`);
    return response.data;
  }

  async rematchArticles(companyId: string) {
    const response = await this.api.post<ApiResponse<any>>('/articles/rematch', { company_id: companyId }, { timeout: 120000 });
    return response.data;
  }

  // Projects
  async getProjects(filters?: any) {
    const params = new URLSearchParams();
    if (filters?.supplier_id) params.set('supplier_id', filters.supplier_id);
    if (filters?.client_id) params.set('client_id', filters.client_id);
    if (filters?.developer_client_id) params.set('developer_client_id', filters.developer_client_id);
    if (filters?.architect_client_id) params.set('architect_client_id', filters.architect_client_id);
    if (filters?.country) params.set('country', filters.country);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.project_type) params.set('project_type', filters.project_type);
    if (filters?.search) params.set('search', filters.search);
    const q = params.toString() ? `?${params.toString()}` : '';
    const response = await this.cachedGet<ApiResponse<any>>(`/projects${q}`);
    return response.data;
  }
  async getProject(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/projects/${id}`);
    return response.data;
  }
  async createProject(data: any) {
    const response = await this.api.post<ApiResponse<any>>('/projects', data);
    this.memoryCache.clear();
    return response.data;
  }
  async updateProject(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/projects/${id}`, data);
    this.memoryCache.clear();
    return response.data;
  }
  async deleteProject(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/projects/${id}`);
    this.memoryCache.clear();
    return response.data;
  }
  async getProjectStats() {
    const response = await this.cachedGet<ApiResponse<any>>('/projects/stats/summary');
    return response.data;
  }

  // ---- Project offers total ----
  async getProjectOffersTotal(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/projects/${id}/offers-total`);
    return response.data;
  }

  // Articles and prices of the project (linked invoice and offer lines)
  async getProjectArticles(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/projects/${id}/articles`);
    return response.data;
  }

  // ---- Project Attachments ----
  async uploadProjectAttachment(projectId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/projects/${projectId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }
  async getProjectAttachments(projectId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/projects/${projectId}/attachments`);
    return response.data;
  }
  async downloadProjectAttachment(projectId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/projects/${projectId}/attachments/${attachmentId}/download`);
    return response.data;
  }
  async deleteProjectAttachment(projectId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/projects/${projectId}/attachments/${attachmentId}`);
    return response.data;
  }

  // ---- Samples (Campioni) ----
  async getSamples(filters: { client_id?: string; project_id?: string; company_id?: string }) {
    const response = await this.api.get<ApiResponse<any>>('/samples', { params: filters });
    return response.data;
  }
  async createSample(data: Record<string, any>) {
    const response = await this.api.post<ApiResponse<any>>('/samples', data);
    return response.data;
  }
  async updateSample(id: string, data: Record<string, any>) {
    const response = await this.api.put<ApiResponse<any>>(`/samples/${id}`, data);
    return response.data;
  }
  async deleteSample(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/samples/${id}`);
    return response.data;
  }
  async getOfferVersions(offerId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/offers/${offerId}/versions`);
    return response.data;
  }

  async recordOfferSent(offerId: string, data: { channel: string; note?: string }) {
    const response = await this.api.post<ApiResponse<any>>(`/offers/${offerId}/versions`, data);
    return response.data;
  }

  async getCompanyDocuments(companyId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/companies/${companyId}/documents`);
    return response.data;
  }

  async getArticleEliminations(companyId: string) {
    const response = await this.api.get<ApiResponse<any>>('/articles/eliminations', { params: { company_id: companyId } });
    return response.data;
  }

  async getClientDocuments(clientId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/clients/${clientId}/documents`);
    return response.data;
  }

  // ---- Project Movements ----
  async getProjectMovements(projectId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/projects/${projectId}/movements`);
    return response.data;
  }
  async addProjectMovement(projectId: string, data: { date: string; action: string }) {
    const response = await this.api.post<ApiResponse<any>>(`/projects/${projectId}/movements`, data);
    return response.data;
  }
  async updateProjectMovement(projectId: string, movementId: string, data: { date?: string; action?: string }) {
    const response = await this.api.put<ApiResponse<any>>(`/projects/${projectId}/movements/${movementId}`, data);
    return response.data;
  }
  async deleteProjectMovement(projectId: string, movementId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/projects/${projectId}/movements/${movementId}`);
    return response.data;
  }
  async uploadProjectMovementAttachment(projectId: string, movementId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/projects/${projectId}/movements/${movementId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }
  async downloadProjectMovementAttachment(projectId: string, movementId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/projects/${projectId}/movements/${movementId}/attachments/${attachmentId}/download`);
    return response.data;
  }
  async deleteProjectMovementAttachment(projectId: string, movementId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/projects/${projectId}/movements/${movementId}/attachments/${attachmentId}`);
    return response.data;
  }

  // ---- User Areas ----
  async getUserAreas(userId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/admin/users/${userId}/areas`);
    return response.data;
  }

  async setUserAreas(userId: string, data: { companyIds: string[]; countries: string[] }) {
    const response = await this.api.put<ApiResponse<any>>(`/admin/users/${userId}/areas`, data);
    this.memoryCache.clear();
    return response.data;
  }

  async getUserVisibleClients(userId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/admin/users/${userId}/visible-clients`);
    return response.data;
  }

  // ---- Admin Overrides ----
  async getUserOverrides(userId: string) {
    const response = await this.api.get<ApiResponse<any>>(`/admin/users/${userId}/overrides`);
    return response.data;
  }

  async addUserOverride(userId: string, clientId: string, overrideType: 'grant' | 'deny') {
    const response = await this.api.post<ApiResponse<any>>(`/admin/users/${userId}/overrides`, { clientId, overrideType });
    this.memoryCache.clear();
    return response.data;
  }

  async removeUserOverride(userId: string, clientId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/admin/users/${userId}/overrides/${clientId}`);
    this.memoryCache.clear();
    return response.data;
  }

  // ---- Admin Countries ----
  async getAdminCountries() {
    const response = await this.api.get<ApiResponse<any>>('/admin/countries');
    return response.data;
  }

  // ---- Opportunities ----
  async getOpportunities(filters?: { client_id?: string; company_id?: string; status?: string; visit_id?: string; report_id?: string }) {
    const response = await this.api.get<ApiResponse<any>>('/opportunities', { params: filters });
    return response.data;
  }

  async getOpportunityById(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/opportunities/${id}`);
    return response.data;
  }

  async createOpportunity(data: any) {
    const response = await this.api.post<ApiResponse<any>>('/opportunities', data);
    return response.data;
  }

  async updateOpportunity(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/opportunities/${id}`, data);
    return response.data;
  }

  async deleteOpportunity(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/opportunities/${id}`);
    return response.data;
  }

  // Opportunity attachments
  async uploadOpportunityAttachment(opportunityId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/opportunities/${opportunityId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }

  async downloadOpportunityAttachment(opportunityId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<{ url: string; filename: string }>>(`/opportunities/${opportunityId}/attachments/${attachmentId}/download`);
    return response.data;
  }

  async deleteOpportunityAttachment(opportunityId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/opportunities/${opportunityId}/attachments/${attachmentId}`);
    return response.data;
  }

  // Opportunity advances
  async addOpportunityAdvance(opportunityId: string, data: { date: string; description: string }) {
    const response = await this.api.post<ApiResponse<any>>(`/opportunities/${opportunityId}/advances`, data);
    return response.data;
  }

  async deleteOpportunityAdvance(opportunityId: string, advanceId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/opportunities/${opportunityId}/advances/${advanceId}`);
    return response.data;
  }

  // Opportunity advance attachments
  async uploadOpportunityAdvanceAttachment(opportunityId: string, advanceId: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/opportunities/${opportunityId}/advances/${advanceId}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }

  async downloadOpportunityAdvanceAttachment(opportunityId: string, advanceId: string, attachmentId: string) {
    const response = await this.api.get<ApiResponse<{ url: string; filename: string }>>(`/opportunities/${opportunityId}/advances/${advanceId}/attachments/${attachmentId}/download`);
    return response.data;
  }

  async deleteOpportunityAdvanceAttachment(opportunityId: string, advanceId: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/opportunities/${opportunityId}/advances/${advanceId}/attachments/${attachmentId}`);
    return response.data;
  }

  // Opportunity exports
  async exportOpportunitiesPdf(filters: any = {}) {
    const response = await this.api.post('/opportunities/export-pdf', filters, { responseType: 'blob' });
    return response.data;
  }

  async exportOpportunitiesExcel(filters: any = {}) {
    const response = await this.api.post('/opportunities/export-excel', filters, { responseType: 'blob' });
    return response.data;
  }

  // ---- Statistics ----
  async getStatistics(filters?: { startDate?: string; endDate?: string }) {
    const response = await this.api.get<ApiResponse<any[]>>('/statistics', { params: filters });
    return response.data;
  }

  // ---- Trips ----
  async getTrips() {
    const response = await this.api.get<ApiResponse<any[]>>('/trips');
    return response.data;
  }

  async getTrip(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/trips/${id}`);
    return response.data;
  }

  async createTrip(data: any) {
    const response = await this.api.post<ApiResponse<any>>('/trips', data);
    return response.data;
  }

  async updateTrip(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/trips/${id}`, data);
    return response.data;
  }

  async deleteTrip(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/trips/${id}`);
    return response.data;
  }

  /** Meetings (visits) filed in a trip */
  async getTripVisits(id: string) {
    const response = await this.api.get<ApiResponse<any[]>>(`/trips/${id}/visits`);
    return response.data;
  }
  async getTripAttachments(id: string) {
    const response = await this.api.get<ApiResponse<any[]>>(`/trips/${id}/attachments`);
    return response.data;
  }
  async uploadTripAttachment(id: string, file: File) {
    const formData = new FormData();
    formData.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/trips/${id}/attachments`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }
  async getTripAttachmentUrl(id: string, attachmentId: string): Promise<string | undefined> {
    const response = await this.api.get<ApiResponse<any>>(`/trips/${id}/attachments/${attachmentId}/download`);
    return response.data?.data?.url;
  }
  async deleteTripAttachment(id: string, attachmentId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/trips/${id}/attachments/${attachmentId}`);
    return response.data;
  }

  // ---- Commercial terms: exclusives, exclusive series, general conditions ----
  async getClientTerms(clientId: string) {
    const response = await this.api.get<ApiResponse<{ terms: any[]; series: any[] }>>(`/terms/clients/${clientId}`);
    return response.data;
  }
  async saveClientTerms(clientId: string, companyId: string, data: Record<string, any>) {
    const response = await this.api.put<ApiResponse<any>>(`/terms/clients/${clientId}/companies/${companyId}`, data);
    return response.data;
  }
  async createExclusiveSeries(clientId: string, data: Record<string, any>) {
    const response = await this.api.post<ApiResponse<any>>(`/terms/clients/${clientId}/series`, data);
    return response.data;
  }
  async updateExclusiveSeries(id: string, data: Record<string, any>) {
    const response = await this.api.put<ApiResponse<any>>(`/terms/series/${id}`, data);
    return response.data;
  }
  async deleteExclusiveSeries(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/terms/series/${id}`);
    return response.data;
  }
  async getCompanyTerms(companyId: string) {
    const response = await this.api.get<ApiResponse<{ terms: any[]; series: any[] }>>(`/terms/companies/${companyId}`);
    return response.data;
  }
  async getGeneralConditions(companyIds: string[]) {
    const response = await this.api.get<ApiResponse<any[]>>('/terms/conditions', { params: { company_id: companyIds.join(',') } });
    return response.data;
  }
  async getGeneralCondition(id: string) {
    const response = await this.api.get<ApiResponse<any>>(`/terms/conditions/${id}`);
    return response.data;
  }
  async createGeneralCondition(data: Record<string, any>) {
    const response = await this.api.post<ApiResponse<any>>('/terms/conditions', data);
    return response.data;
  }
  async updateGeneralCondition(id: string, data: Record<string, any>) {
    const response = await this.api.put<ApiResponse<any>>(`/terms/conditions/${id}`, data);
    return response.data;
  }
  async deleteGeneralCondition(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/terms/conditions/${id}`);
    return response.data;
  }
  async uploadGeneralConditionFile(id: string, file: File) {
    const fd = new FormData();
    fd.append('file', file);
    const response = await this.api.post<ApiResponse<any>>(`/terms/conditions/${id}/attachments`, fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  }
  async getGeneralConditionFileUrl(id: string, fileId: string): Promise<string | undefined> {
    const response = await this.api.get<ApiResponse<any>>(`/terms/conditions/${id}/attachments/${fileId}/download`);
    return response.data?.data?.url;
  }
  async deleteGeneralConditionFile(id: string, fileId: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/terms/conditions/${id}/attachments/${fileId}`);
    return response.data;
  }

  /** Change history: of one record, or of everything linked to a client */
  async getChanges(params: { entity_type?: string; entity_id?: string; client_id?: string; limit?: number }) {
    const response = await this.api.get<ApiResponse<any[]>>('/changes', { params });
    return response.data;
  }

  // ---- Ferie (leave planner) ----
  async leaveBootstrap() {
    const response = await this.api.get<ApiResponse<any>>('/leave/bootstrap');
    return response.data;
  }

  async leaveOverview(from: string, to: string) {
    const response = await this.api.get<ApiResponse<any>>('/leave/overview', { params: { from, to }, timeout: 20000 });
    return response.data;
  }

  async createLeave(data: any) {
    const response = await this.api.post<ApiResponse<any>>('/leave/entries', data);
    return response.data;
  }

  async updateLeave(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/leave/entries/${id}`, data);
    return response.data;
  }

  async deleteLeave(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/leave/entries/${id}`);
    return response.data;
  }

  async createClosure(data: any) {
    const response = await this.api.post<ApiResponse<any>>('/leave/closures', data);
    return response.data;
  }

  async updateClosure(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/leave/closures/${id}`, data);
    return response.data;
  }

  async deleteClosure(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/leave/closures/${id}`);
    return response.data;
  }

  async leaveHolidays(from: string, to: string, countries?: string[]) {
    const params: Record<string, string> = { from, to };
    if (countries && countries.length) params.countries = countries.join(',');
    const response = await this.api.get<ApiResponse<any>>('/leave/holidays', { params, timeout: 20000 });
    return response.data;
  }

  async createCustomHoliday(data: { country: string; date: string; name: string }) {
    const response = await this.api.post<ApiResponse<any>>('/leave/holidays', data);
    return response.data;
  }

  async deleteCustomHoliday(id: string) {
    const response = await this.api.delete<ApiResponse<any>>(`/leave/holidays/${id}`);
    return response.data;
  }

  async getLeaveCalendarToken(reset = false) {
    const response = reset
      ? await this.api.post<ApiResponse<{ token: string }>>('/leave/calendar-token/reset')
      : await this.api.get<ApiResponse<{ token: string }>>('/leave/calendar-token');
    return response.data;
  }

  async getLeaveUsers() {
    const response = await this.api.get<ApiResponse<any[]>>('/leave/users');
    return response.data;
  }

  async updateLeaveUser(id: string, data: any) {
    const response = await this.api.put<ApiResponse<any>>(`/leave/users/${id}`, data);
    return response.data;
  }

  async createLeaveUser(data: { name: string; email: string; password: string }) {
    const response = await this.api.post<ApiResponse<any>>('/leave/users', data);
    return response.data;
  }

  async setLeaveUserPassword(id: string, password: string) {
    const response = await this.api.patch<ApiResponse<any>>(`/leave/users/${id}/password`, { password });
    return response.data;
  }
}

export const apiService = new ApiService();
