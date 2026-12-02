import React from 'react';

/** State of an article in the supplier's collection (yearly eliminations). */
export const LIFECYCLE_OPTIONS = [
  { value: 'in_collezione', label: 'In collezione' },
  { value: 'eliminazione_programmata', label: 'Eliminazione programmata' },
  { value: 'eliminato', label: 'Eliminato' },
];

type Art = { lifecycle_status?: string | null; elimination_year?: number | null; discontinued?: boolean } | null | undefined;

const stateOf = (a: Art) => a?.lifecycle_status || (a?.discontinued ? 'eliminato' : 'in_collezione');

/** "Eliminato · 2027", "Eliminazione programmata · 2027", or '' for articles in the collection. */
export const lifecycleLabel = (a: Art) => {
  const s = stateOf(a);
  if (s === 'in_collezione') return '';
  const label = s === 'eliminato' ? 'Eliminato' : 'Eliminazione programmata';
  return a?.elimination_year ? `${label} · ${a.elimination_year}` : label;
};

export const isOutOfCollection = (a: Art) => stateOf(a) !== 'in_collezione';

export const LifecycleBadge: React.FC<{ article: Art }> = ({ article }) => {
  const text = lifecycleLabel(article);
  if (!text) return null;
  const sold = stateOf(article) === 'eliminato';
  return (
    <span
      title={sold ? 'Articolo eliminato dalla collezione' : 'Articolo in uscita dalla collezione'}
      style={{
        display: 'inline-flex', marginLeft: 6, padding: '1px 7px', borderRadius: 999, fontSize: '0.7rem', fontWeight: 600,
        whiteSpace: 'nowrap', verticalAlign: 'middle', fontFamily: 'var(--font-family, inherit)', letterSpacing: 0,
        background: sold ? 'rgba(175,96,71,0.12)' : 'rgba(196,140,40,0.14)',
        color: sold ? 'var(--color-error, #AF6047)' : '#8a6214',
      }}
    >{text}</span>
  );
};
