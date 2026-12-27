import { filtersChosen, type SearchCriteria } from '@web/lib/askSearch';
import { useAsk } from '@web/stores/ask';

/** The words of the filters (the former form's, in the page's language). */
export type SearchFiltersCopy = {
  filters: string;
  minRating: string;
  ratings: [string, string][];
  writtenIn: string;
  languages: [string, string][];
  quick: [string, string][];
  amenities: string;
  amenityList: [string, string][];
  setting: string;
  settingList: [string, string][];
  submit: string;
};

type Flag = 'pets' | 'free' | 'instant' | 'flexibleCancellation' | 'verified' | 'deals';

/**
 * What a search asks beyond the sentence's blanks, folded under it: the lowest rating, the language of the listing, the quick
 * filters, the amenities and the setting. They change the criteria the sentence shows (a pet, a setting, a free stay are said in it
 * too); « Rechercher » searches them on Akoste, wherever the sentence was last sent.
 */
export function SearchFilters({ copy: C, onSearch }: { copy: SearchFiltersCopy; onSearch(): void }) {
  const q = useAsk(s => s.q) as SearchCriteria;
  const change = useAsk(s => s.change);
  const chosen = filtersChosen(q);
  const toggle = (list: 'amenities' | 'settings', value: string) => {
    const now = (q[list] as string[] | undefined) || [];
    change({ [list]: now.includes(value) ? now.filter(v => v !== value) : [...now, value] });
  };
  const select = (name: 'minRating' | 'writtenIn', label: string, options: [string, string][]) => (
    <div class="field">
      <label for={name}>{label}</label>
      <select
        id={name}
        name={name}
        onChange={e => change({ [name]: (e.currentTarget as HTMLSelectElement).value })}
      >
        {options.map(([value, text]) => (
          <option key={value} value={value} selected={value === (q[name] || '')}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
  const chip = (name: string, checked: boolean, onChange: () => void, text: string, value?: string) => (
    <label class="chip-pick" key={`${name}-${value || ''}`}>
      <input type="checkbox" name={name} value={value} checked={checked} onChange={onChange} />
      <span>{text}</span>
    </label>
  );
  return (
    <details class="search-filters" id="search-filters">
      <summary>
        <svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M4 6h16M7 12h10M10 18h4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
        </svg>
        {C.filters}
        <span id="filters-count">{chosen ? ` (${chosen})` : ''}</span>
      </summary>
      <div class="filters-body">
        <div class="filters-fields">
          {select('minRating', C.minRating, C.ratings)}
          {select('writtenIn', C.writtenIn, C.languages)}
        </div>
        <div class="chips-pick">
          {C.quick.map(([name, text]) =>
            chip(name, Boolean(q[name as Flag]), () => change({ [name]: !q[name as Flag] }), text),
          )}
        </div>
        <fieldset>
          <legend>{C.amenities}</legend>
          <div class="chips-pick">
            {C.amenityList.map(([value, text]) =>
              chip('amenities', (q.amenities || []).includes(value), () => toggle('amenities', value), text, value),
            )}
          </div>
        </fieldset>
        <fieldset>
          <legend>{C.setting}</legend>
          <div class="chips-pick">
            {C.settingList.map(([value, text]) =>
              chip('settings', (q.settings || []).includes(value), () => toggle('settings', value), text, value),
            )}
          </div>
        </fieldset>
        <button class="pill-btn primary search-go" type="button" onClick={onSearch}>
          <svg aria-hidden="true">
            <use href="#ic-search" />
          </svg>
          {C.submit}
        </button>
      </div>
    </details>
  );
}
