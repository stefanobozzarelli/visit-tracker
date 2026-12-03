import React, { useMemo, useState } from 'react';
import { tr } from '../i18n';

export interface ProjectOption { id: string; label: string; search?: string }

const norm = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Project choice with a search box: typing part of the name (or code, client…)
 * narrows the list. Every word typed must appear, in any order.
 */
export const ProjectPicker: React.FC<{
  value: string;
  onChange: (id: string) => void;
  options: ProjectOption[];
  emptyLabel: string;
  disabled?: boolean;
  name?: string;
  style?: React.CSSProperties;
  title?: string;
}> = ({ value, onChange, options, emptyLabel, disabled, name, style, title }) => {
  const [q, setQ] = useState('');
  const { shown, matches } = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    if (!words.length) return { shown: options, matches: options.length };
    const hit = (o: ProjectOption) => words.every(w => norm(`${o.label} ${o.search || ''}`).includes(w));
    // the chosen project stays in the list even when it does not match
    return { shown: options.filter(o => o.id === value || hit(o)), matches: options.filter(hit).length };
  }, [q, options, value]);

  const onSearch = (text: string) => {
    setQ(text);
    // A single match is picked right away
    const words = norm(text).split(/\s+/).filter(Boolean);
    if (!words.length) return;
    const found = options.filter(o => words.every(w => norm(`${o.label} ${o.search || ''}`).includes(w)));
    if (found.length === 1 && found[0].id !== value) onChange(found[0].id);
  };

  return (
    <div className="project-picker" style={{ display: 'flex', flexDirection: 'column', gap: 6, ...style }}>
      <input
        type="search"
        value={q}
        onChange={e => onSearch(e.target.value)}
        placeholder={tr('Cerca progetto per nome o codice…')}
        disabled={disabled}
        aria-label={tr('Cerca progetto per nome o codice…')}
      />
      <select name={name} value={value} onChange={e => onChange(e.target.value)} disabled={disabled} title={title}>
        <option value="">{emptyLabel}</option>
        {shown.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      {q && <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary, #937D64)' }}>
        {matches === 0 ? tr('Nessun progetto trovato') : matches === 1 ? tr('1 progetto trovato') : tr('{n} progetti trovati', { n: matches })}
      </span>}
    </div>
  );
};
