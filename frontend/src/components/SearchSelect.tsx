import React, { useEffect, useMemo, useRef, useState } from 'react';
import '../styles/SearchSelect.css';

const norm = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export type SearchOption = { id: string; name: string };

/**
 * A select you can type in: the field shows the chosen name, typing part of a name narrows the
 * list, Enter or a click picks it. `emptyLabel` is the "none / all" choice at the top.
 */
export const SearchSelect: React.FC<{
  value: string;
  onChange: (id: string) => void;
  options: SearchOption[];
  emptyLabel: string;
  placeholder?: string;
  className?: string;
  id?: string;
  ariaLabel?: string;
}> = ({ value, onChange, options, emptyLabel, placeholder, className, id, ariaLabel }) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const sorted = useMemo(() => [...options].sort((a, b) => (a.name || '').localeCompare(b.name || '')), [options]);
  const selected = sorted.find(o => o.id === value);
  const matches = useMemo(() => {
    const t = norm(q.trim());
    return t ? sorted.filter(o => norm(o.name).includes(t)) : sorted;
  }, [sorted, q]);
  // the "none / all" row is index 0 only when nothing is typed
  const rows: (SearchOption | null)[] = q.trim() ? matches : [null, ...matches];

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  useEffect(() => { setHi(0); }, [q]);
  useEffect(() => {
    const el = listRef.current?.children[hi] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [hi]);

  const close = () => { setOpen(false); setQ(''); };
  const pick = (o: SearchOption | null) => { onChange(o ? o.id : ''); close(); };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi(h => Math.min(h + 1, rows.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && rows[hi] !== undefined) pick(rows[hi]); }
    else if (e.key === 'Escape') { close(); (e.target as HTMLInputElement).blur(); }
  };

  return (
    <div className={`ss-wrap${value ? ' has-value' : ''}`} ref={wrapRef}>
      <input
        id={id}
        type="text"
        className={`ss-input ${className || ''}${value ? ' active' : ''}`}
        value={open ? q : (selected?.name || '')}
        placeholder={open ? (selected?.name || placeholder || emptyLabel) : emptyLabel}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={e => { setQ(e.target.value); setOpen(true); }}
        onKeyDown={onKey}
        aria-label={ariaLabel || emptyLabel}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
      />
      {value && !open && (
        <button type="button" className="ss-clear" aria-label="✕" onClick={() => onChange('')}>✕</button>
      )}
      {open && (
        <ul className="ss-list" ref={listRef} role="listbox">
          {rows.length === 0 && <li className="ss-none">—</li>}
          {rows.map((o, i) => (
            <li
              key={o ? o.id : '__none__'}
              role="option"
              aria-selected={o ? o.id === value : !value}
              className={`ss-opt${i === hi ? ' hi' : ''}${(o ? o.id === value : !value) ? ' sel' : ''}${o ? '' : ' ss-opt-empty'}`}
              onMouseDown={e => { e.preventDefault(); pick(o); }}
              onMouseEnter={() => setHi(i)}
            >
              {o ? o.name : emptyLabel}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default SearchSelect;
