import React from 'react';
import { SearchSelect, SearchOption } from './SearchSelect';
import { tr } from '../i18n';

export type OpenTodoRow = { id: string; title: string; client: string | null; company: string | null; assignee: string | null };

/** "Title · client/supplier · assignee": what the search list shows for an open Da Fare */
export const openTodoOptions = (rows: OpenTodoRow[]): SearchOption[] =>
  rows.map(r => ({ id: r.id, name: [r.title, r.client || r.company, r.assignee].filter(Boolean).join(' · ') }));

/**
 * Email → Da Fare: create a new one, or add the email as a sviluppo (update) of an open one found by search.
 * Used by the Outlook panel (/outlook) and by the review of forwarded emails (/email-proposte/:id).
 */
export const EmailTargetPicker: React.FC<{
  id: string;
  mode: 'new' | 'existing';
  targetId: string;
  options: SearchOption[];
  onMode: (m: 'new' | 'existing') => void;
  onTarget: (id: string) => void;
}> = ({ id, mode, targetId, options, onMode, onTarget }) => (
  <div className="fc-field ol-target">
    <div className="ol-target-switch" role="radiogroup" aria-label={tr('Dove salvare questa email')}>
      <button type="button" role="radio" aria-checked={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => onMode('new')}>
        {tr('Nuovo Da Fare')}
      </button>
      <button type="button" role="radio" aria-checked={mode === 'existing'} className={mode === 'existing' ? 'on' : ''} onClick={() => onMode('existing')}>
        {tr('Sviluppo di un Da Fare esistente')}
      </button>
    </div>
    {mode === 'existing' && (
      <>
        <label htmlFor={id}>{tr('Da Fare aperto')} *</label>
        <SearchSelect id={id} value={targetId} onChange={onTarget} options={options}
          emptyLabel={tr('Scegli il Da Fare...')} placeholder={tr('Cerca titolo, cliente, fornitore...')} />
        {!options.length && <p className="fc-hint" style={{ margin: '0.3rem 0 0' }}>{tr('Nessun Da Fare aperto da mostrare.')}</p>}
      </>
    )}
  </div>
);

/** Text of the save button: new Da Fare and/or sviluppi */
export const saveLabel = (nNew: number, nUpd: number): string => {
  if (!nUpd) return nNew === 1 ? tr('Crea attività') : tr('Crea {n} attività', { n: nNew });
  if (!nNew) return nUpd === 1 ? tr('Aggiungi sviluppo') : tr('Aggiungi {n} sviluppi', { n: nUpd });
  return tr('Crea {a} e aggiungi {b} sviluppi', { a: nNew, b: nUpd });
};

/** Title of the "done" screen */
export const doneTitle = (items: { update?: boolean }[]): string => {
  const upd = items.filter(i => i.update).length;
  const nNew = items.length - upd;
  if (!upd) return nNew === 1 ? tr('Attività creata') : tr('{n} attività create', { n: nNew });
  if (!nNew) return upd === 1 ? tr('Sviluppo aggiunto') : tr('{n} sviluppi aggiunti', { n: upd });
  return tr('Fatto');
};
