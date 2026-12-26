import type { Ref } from 'preact';

import { CityCombobox } from '@web/components/molecules/CityCombobox';
import { chosenFilters } from '@web/lib/searchQuery';
import { useSearch } from '@web/stores/search';

/** The words the search form is written in (the site's HTML, in the page's language). */
export type SearchFormCopy = {
  destination: string;
  placeholder: string;
  suggested: string;
  around: string;
  radii: [string, string][];
  checkIn: string;
  checkOut: string;
  from: string;
  to: string;
  nights: string;
  guests: string;
  submit: string;
  flexible: string;
  filters: string;
  maxPrice: string;
  minRating: string;
  ratings: [string, string][];
  writtenIn: string;
  languages: [string, string][];
  quick: [string, string][];
  amenities: string;
  amenityList: [string, string][];
  setting: string;
  settingList: [string, string][];
};

type Props = {
  copy: SearchFormCopy;
  form: Ref<HTMLFormElement>;
  onSubmit(): void;
  onDay(name: 'checkIn' | 'from'): void;
};

const Chip = ({ name, value, text }: { name: string; value?: string; text: string }) => (
  <label class="chip-pick">
    <input type="checkbox" name={name} value={value} />
    <span>{text}</span>
  </label>
);

/**
 * The search form (web/static/search/): the destination, around it, the dates (exact, or a period and its nights), the guests and the
 * filters. Its fields are the form's own: the page shows what is asked in them and reads them back (`show`, `read`); the store
 * says whether the dates are flexible and which filters the search asked.
 */
export function SearchForm({ copy: C, form, onSubmit, onDay }: Props) {
  const flexible = useSearch(state => state.flexible);
  const setFlexible = useSearch(state => state.setFlexible);
  const chosen = useSearch(state => (state.query ? chosenFilters(state.query) : 0));
  return (
    <form
      class="search-form"
      id="search-form"
      role="search"
      novalidate
      ref={form}
      onSubmit={event => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div class="search-fields">
        <div class="field grow city-field">
          <label for="city">{C.destination}</label>
          <CityCombobox placeholder={C.placeholder} listLabel={C.suggested} />
        </div>
        <div class="field radius">
          <label for="radius">{C.around}</label>
          <select id="radius" name="radius">
            {C.radii.map(([value, text]) => (
              <option value={value}>{text}</option>
            ))}
          </select>
        </div>
        <div class="field" data-exact="" hidden={flexible}>
          <label for="checkIn">{C.checkIn}</label>
          <input id="checkIn" name="checkIn" type="date" onChange={() => onDay('checkIn')} />
        </div>
        <div class="field" data-exact="" hidden={flexible}>
          <label for="checkOut">{C.checkOut}</label>
          <input id="checkOut" name="checkOut" type="date" />
        </div>
        <div class="field" data-flexible="" hidden={!flexible}>
          <label for="from">{C.from}</label>
          <input id="from" name="from" type="date" onChange={() => onDay('from')} />
        </div>
        <div class="field" data-flexible="" hidden={!flexible}>
          <label for="to">{C.to}</label>
          <input id="to" name="to" type="date" />
        </div>
        <div class="field narrow" data-flexible="" hidden={!flexible}>
          <label for="nights">{C.nights}</label>
          <input id="nights" name="nights" type="number" min="1" max="30" step="1" inputMode="numeric" />
        </div>
        <div class="field narrow">
          <label for="guests">{C.guests}</label>
          <input id="guests" name="guests" type="number" min="1" max="50" step="1" inputMode="numeric" />
        </div>
        <button class="pill-btn primary search-go" type="submit">
          <svg aria-hidden="true">
            <use href="#ic-search" />
          </svg>
          {C.submit}
        </button>
      </div>
      <label class="chip-pick flexible-toggle">
        <input
          type="checkbox"
          name="flexible"
          id="flexible"
          onChange={event => setFlexible((event.currentTarget as HTMLInputElement).checked)}
        />
        <span>{C.flexible}</span>
      </label>
      <details class="search-filters">
        <summary>
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path
              d="M4 6h16M7 12h10M10 18h4"
              fill="none"
              stroke="currentColor"
              stroke-width="2.2"
              stroke-linecap="round"
            />
          </svg>
          {C.filters}
          <span id="filters-count">{chosen ? ` (${chosen})` : ''}</span>
        </summary>
        <div class="filters-body">
          <div class="field narrow">
            <label for="maxPrice">{C.maxPrice}</label>
            <input id="maxPrice" name="maxPrice" type="text" inputMode="decimal" autocomplete="off" />
          </div>
          <div class="field narrow">
            <label for="minRating">{C.minRating}</label>
            <select id="minRating" name="minRating">
              {C.ratings.map(([value, text]) => (
                <option value={value}>{text}</option>
              ))}
            </select>
          </div>
          <div class="field narrow">
            <label for="writtenIn">{C.writtenIn}</label>
            <select id="writtenIn" name="writtenIn">
              {C.languages.map(([value, text]) => (
                <option value={value}>{text}</option>
              ))}
            </select>
          </div>
          <div class="chips-pick">
            {C.quick.map(([name, text]) => (
              <Chip name={name} text={text} />
            ))}
          </div>
          <fieldset>
            <legend>{C.amenities}</legend>
            <div class="chips-pick">
              {C.amenityList.map(([value, text]) => (
                <Chip name="amenities" value={value} text={text} />
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend>{C.setting}</legend>
            <div class="chips-pick">
              {C.settingList.map(([value, text]) => (
                <Chip name="settings" value={value} text={text} />
              ))}
            </div>
          </fieldset>
          <button class="pill-btn primary" type="submit">
            {C.submit}
          </button>
        </div>
      </details>
    </form>
  );
}
