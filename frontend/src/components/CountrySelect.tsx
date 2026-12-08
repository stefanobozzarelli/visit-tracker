import React, { useMemo, useState } from 'react';
import { tr } from '../i18n';
import { canonicalCountry, countryOptions } from '../utils/countries';

const norm = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Country field with a search box: typing part of the name narrows the list and a
 * single match is picked right away. A country that is not in the list can be added.
 * `extra` adds countries in use; `limitTo` (a non-admin's own countries) replaces the
 * whole list when it is not empty. The saved value is always kept.
 */
export const CountrySelect: React.FC<{
  value: string;
  onChange: (country: string) => void;
  extra?: (string | null | undefined)[];
  limitTo?: string[];
  required?: boolean;
  disabled?: boolean;
  emptyLabel?: string;
}> = ({ value, onChange, extra, limitTo, required, disabled, emptyLabel }) => {
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');

  const all = useMemo(() => {
    if (limitTo && limitTo.length) {
      const own = [...new Set([...limitTo.map(canonicalCountry), canonicalCountry(value)].filter(Boolean))];
      return own.sort((a, b) => a.localeCompare(b));
    }
    return countryOptions(extra || [], [value]);
  }, [extra, limitTo, value]);
  const matches = useMemo(() => {
    const t = norm(q.trim());
    return t ? all.filter(c => norm(c).includes(t)) : all;
  }, [all, q]);
  // the chosen country stays in the list even when it does not match
  const shown = value && !matches.includes(value) ? [value, ...matches] : matches;

  const onSearch = (text: string) => {
    setQ(text);
    const t = norm(text.trim());
    if (!t) return;
    const found = all.filter(c => norm(c).includes(t));
    if (found.length === 1 && found[0] !== value) onChange(found[0]);
  };

  const addCountry = (name: string) => {
    const c = canonicalCountry(name);
    if (!c) return;
    onChange(c);
    setAdding(false); setNewName(''); setQ('');
  };

  if (adding) {
    return (
      <div className="fc-inline country-select-add" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          type="text"
          value={newName}
          onChange={e => setNewName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addCountry(newName); } }}
          placeholder={tr('Nome del nuovo paese...')}
          autoFocus
          style={{ flex: 1 }}
        />
        <button type="button" className="pd-btn pd-btn-primary pd-btn-sm" onClick={() => addCountry(newName)}>OK</button>
        <button type="button" className="pd-btn pd-btn-sm" onClick={() => { setAdding(false); setNewName(''); }}>✕</button>
      </div>
    );
  }

  const typed = q.trim();
  return (
    <div className="country-select" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <input
        type="search"
        value={q}
        onChange={e => onSearch(e.target.value)}
        placeholder={tr('Cerca paese…')}
        aria-label={tr('Cerca paese…')}
        disabled={disabled}
      />
      <select
        value={value}
        onChange={e => {
          if (e.target.value === '__add_new__') { setNewName(typed); setAdding(true); }
          else onChange(e.target.value);
        }}
        required={required}
        disabled={disabled}
      >
        <option value="">{emptyLabel || tr('Seleziona paese...')}</option>
        {shown.map(c => <option key={c} value={c}>{c}</option>)}
        <option value="__add_new__">{tr('+ Aggiungi nuovo paese...')}</option>
      </select>
      {typed && matches.length === 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-tertiary, #937D64)' }}>{tr('Nessun paese trovato')}</span>
          <button type="button" className="pd-btn pd-btn-sm" onClick={() => addCountry(typed)}>
            {tr('+ Aggiungi «{name}»', { name: typed })}
          </button>
        </div>
      )}
    </div>
  );
};
