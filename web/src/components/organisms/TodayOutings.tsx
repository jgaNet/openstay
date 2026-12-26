import { TodayThing } from '@web/components/molecules/TodayThing';
import { S } from '@web/lib/akoste';
import type { Stage, Trip, TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { useTravellerToday } from '@web/stores/travellerToday';

/** How many things to do the dashboard shows at the stage; the others are in the search of what to add. */
const SHOWN = 8;

/**
 * The things to do at the stage the traveller is at, or goes to next: the outings and the places around it that Akoste's source
 * proposes (GET /trips/{id}/stages/{stageId}/events and …/sights), in a list that scrolls sideways, each added to the trip on its
 * day in one gesture, or shown in the trip already; their source credited. None found: said, with the way to add one's own.
 */
export function TodayOutings({ stage, trip, now }: { stage: Stage | null; trip: Trip; now: TripNow }) {
  const W = todayWords();
  const pack = useTravellerToday(state => (stage ? state.packs[stage.id] : undefined));
  if (!stage) return null;
  const open = (mode: 'search' | 'write') => useTravellerToday.getState().openSheet({ stageId: stage.id, mode, scope: 'all' }); // prettier-ignore
  const things = pack?.kind === 'read' ? pack.things.slice(0, SHOWN) : [];
  return (
    <section
      class="today-card tt-outings"
      id="outings"
      aria-labelledby="outings-title"
      aria-busy={pack?.kind === 'loading'}
    >
      <div class="today-card-head">
        <h2 id="outings-title">{W.outingsTitle(stage.place.name)}</h2>
        {things.length > 0 && (
          <button type="button" class="link-btn" data-action="see-all" onClick={() => open('search')}>
            {W.seeAll}
          </button>
        )}
      </div>
      {(!pack || pack.kind === 'loading') && <p class="muted">{W.outingsLoading(stage.place.name)}</p>}
      {pack && pack.kind !== 'loading' && things.length === 0 && (
        <div class="tt-empty">
          <p class="muted">{pack.kind === 'error' ? pack.text : W.outingsEmpty(stage.place.name)}</p>
          <button type="button" class="pill-btn" data-action="write" onClick={() => open('write')}>
            {W.addYourself}
          </button>
        </div>
      )}
      {things.length > 0 && (
        <ul class="tt-things" role="list">
          {things.map(thing => (
            <TodayThing key={thing.id} thing={thing} stage={stage} trip={trip} today={now.today} variant="card" />
          ))}
        </ul>
      )}
      {pack?.kind === 'read' && pack.source && things.length > 0 && (
        <p class="tt-credit">
          {S().followable(pack.source.url) ? (
            <a href={S().followable(pack.source.url)!} target="_blank" rel="noopener">
              {W.source(pack.source.name, pack.source.licence)}
            </a>
          ) : (
            W.source(pack.source.name, pack.source.licence)
          )}
        </p>
      )}
    </section>
  );
}
