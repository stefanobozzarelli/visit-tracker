import React, { useState } from 'react';
import { Client, Company, User } from '../types';
import '../styles/MobileTasks.css';
import { tr } from '../i18n';

interface MobileTaskFormProps {
  clients: Client[];
  companies: Company[];
  users: User[];
  currentUserId: string;
  isStefano: boolean;
  onSave: (data: {
    title: string;
    category: string;
    priority: number;
    dueDate: string;
    clientId: string;
    companyId: string;
    assignedToUserId: string;
  }) => Promise<void>;
  onClose: () => void;
}

export const MobileTaskForm: React.FC<MobileTaskFormProps> = ({
  clients,
  companies,
  users,
  currentUserId,
  isStefano,
  onSave,
  onClose,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('work');
  const [priority, setPriority] = useState(1);
  const [dueDate, setDueDate] = useState('');
  const [clientId, setClientId] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [assignedTo, setAssignedTo] = useState(currentUserId);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      await onSave({
        title: title.trim(),
        category,
        priority,
        dueDate,
        clientId,
        companyId,
        assignedToUserId: assignedTo,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-form-overlay" onClick={onClose}>
      <div className="mt-form-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="mt-form-header">
          <span className="mt-form-title">{tr('Nuova attività')}</span>
          <button className="mt-form-cancel" type="button" onClick={onClose}>
            {tr('Annulla')}
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Title */}
          <div className="mt-form-group">
            <label className="mt-form-label">{tr('Titolo')} *</label>
            <input
              className="mt-form-input"
              type="text"
              placeholder={tr('Cosa bisogna fare?')}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
              required
            />
          </div>

          {/* Category */}
          <div className="mt-form-group">
            <label className="mt-form-label">{tr('Categoria')}</label>
            <select
              className="mt-form-select"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="work">{tr('Lavoro')}</option>
              <option value="personal">{tr('Personale')}</option>
              {isStefano && <option value="architectural_lines">{tr('Linee arch.')}</option>}
            </select>
          </div>

          {/* Priority */}
          <div className="mt-form-group">
            <label className="mt-form-label">{tr('Priorità')}</label>
            <div className="mt-star-picker">
              {[1, 2, 3].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`mt-star-pick${n <= priority ? ' filled' : ''}`}
                  onClick={() => setPriority(n)}
                >
                  {n <= priority ? '\u2605' : '\u2606'}
                </button>
              ))}
            </div>
          </div>

          {/* Due date */}
          <div className="mt-form-group">
            <label className="mt-form-label">{tr('Scadenza')}</label>
            <input
              className="mt-form-input"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>

          {/* Client */}
          <div className="mt-form-group">
            <label className="mt-form-label">{tr('Cliente')}</label>
            <select
              className="mt-form-select"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
            >
              <option value="">{tr('Nessuno')}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Company */}
          <div className="mt-form-group">
            <label className="mt-form-label">{tr('Fornitore')}</label>
            <select
              className="mt-form-select"
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
            >
              <option value="">{tr('Nessuno')}</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Assigned to */}
          <div className="mt-form-group">
            <label className="mt-form-label">{tr('Assegnata a')}</label>
            <select
              className="mt-form-select"
              value={assignedTo}
              onChange={(e) => setAssignedTo(e.target.value)}
            >
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            className="mt-form-submit"
            disabled={saving || !title.trim()}
          >
            {saving ? tr('Salvataggio...') : tr('Salva attività')}
          </button>
        </form>
      </div>
    </div>
  );
};

export default MobileTaskForm;
