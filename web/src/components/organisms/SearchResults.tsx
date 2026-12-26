import { ResultsMap } from '@web/components/molecules/ResultsMap';
import { SearchHomeCard } from '@web/components/molecules/SearchHomeCard';
import { SearchRoomCard } from '@web/components/molecules/SearchRoomCard';
import type { Area } from '@web/lib/searchQuery';
import { useSearch } from '@web/stores/search';

export type SearchResultsCopy = {
  type: string;
  kinds: [string, string][];
  sortBy: string;
  sorts: [string, string][];
  areaNote: string;
  backToCity: string;
  results: string;
};

type Props = {
  copy: SearchResultsCopy;
  onOrder(): void;
  onClearArea(): void;
  onArea(area: Area): void;
};

/**
 * The results of a search (web/static/search/): their title, the type and the order (fields of the search form), the map's own zone,
 * the status line, the map and the cards, as the store holds them.
 */
export function SearchResults({ copy: C, onOrder, onClearArea, onArea }: Props) {
  const { title, status, busy, cards, query } = useSearch();
  return (
    <section class="search-results" aria-labelledby="results-title">
      <div class="results-head">
        <h2 id="results-title" aria-live="polite">
          {title}
        </h2>
        <div class="results-tools">
          <label>
            {C.type}{' '}
            <select name="kind" form="search-form" onChange={onOrder}>
              {C.kinds.map(([value, text]) => (
                <option value={value}>{text}</option>
              ))}
            </select>
          </label>
          <label>
            {C.sortBy}{' '}
            <select name="sort" form="search-form" onChange={onOrder}>
              {C.sorts.map(([value, text]) => (
                <option value={value}>{text}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {/* The map's own zone is said as such; a region is its name, not a zone. */}
      <p class="area-note" id="area-note" hidden={!query || !query.area || Boolean(query.region)}>
        {C.areaNote}{' '}
        <button class="linkbtn" id="clear-area" type="button" hidden={!query || !query.city} onClick={onClearArea}>
          {C.backToCity}
        </button>
      </p>
      <p class={`search-status ${status.kind}`.trim()} id="search-status" role="status" hidden={!status.text}>
        {status.text}
      </p>
      <ResultsMap onArea={onArea} />
      <ul class="cards" id="results" aria-label={C.results} aria-busy={busy ? 'true' : undefined}>
        {cards.map(card =>
          card.kind === 'home' ? (
            <SearchHomeCard
              key={`h-${card.id}`}
              listing={card.listing}
              total={card.total}
              query={card.query}
              windows={card.windows}
            />
          ) : (
            <SearchRoomCard key={`r-${card.id}`} type={card.type} query={card.query} />
          ),
        )}
      </ul>
    </section>
  );
}
