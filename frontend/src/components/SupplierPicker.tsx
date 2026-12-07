import React, { useEffect, useMemo, useState } from 'react';
import { apiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { tr } from '../i18n';

/**
 * Supplier checkboxes for the quick "new client" forms (new meeting, projects).
 * A client must be linked to at least one supplier, otherwise colleagues of that
 * supplier and country never see it. Non-admins only get their own suppliers, and
 * when they have just one it is ticked for them.
 */
export const SupplierPicker: React.FC<{ selected: string[]; onChange: (ids: string[]) => void }> = ({ selected, onChange }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'master_admin';
  const [companies, setCompanies] = useState<any[]>([]);
  const [areaIds, setAreaIds] = useState<string[]>([]);

  useEffect(() => {
    (async () => {
      try {
        const r = await apiService.getCompanies();
        if (r.success && r.data) setCompanies([...r.data].sort((a: any, b: any) => (a.name || '').localeCompare(b.name || '')));
      } catch {}
      if (!isAdmin) {
        try {
          const r = await apiService.getMyAreas();
          if (r.success && r.data) setAreaIds(r.data.companies?.map((c: any) => c.id) || []);
        } catch {}
      }
    })();
  }, [isAdmin]);

  const options = useMemo(() => {
    if (isAdmin || areaIds.length === 0) return companies;
    return companies.filter(c => areaIds.includes(c.id));
  }, [companies, areaIds, isAdmin]);

  // Only one supplier available: tick it
  useEffect(() => {
    if (options.length === 1 && selected.length === 0) onChange([options[0].id]);
  }, [options]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string, on: boolean) => onChange(on ? [...selected, id] : selected.filter(x => x !== id));

  return (
    <div className="form-group">
      <label>{tr('Fornitori del cliente')} *</label>
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0.35rem',
        maxHeight: 180, overflowY: 'auto', padding: '0.5rem', borderRadius: 8, border: '1px solid var(--color-border)',
      }}>
        {options.map(c => (
          <label key={c.id} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', cursor: 'pointer', fontWeight: selected.includes(c.id) ? 600 : 400 }}>
            <input type="checkbox" checked={selected.includes(c.id)} onChange={e => toggle(c.id, e.target.checked)}
              style={{ margin: 0, width: 15, height: 15, accentColor: '#6F303A' }} />
            {c.name}
          </label>
        ))}
      </div>
      <div style={{ marginTop: '0.3rem', fontSize: '0.75rem', color: 'var(--color-text-tertiary)' }}>
        {tr('Scegli almeno un fornitore: così il cliente lo vedono anche i colleghi della stessa zona.')}
      </div>
    </div>
  );
};

export default SupplierPicker;
