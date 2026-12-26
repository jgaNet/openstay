import { CoverArt, sceneOf } from '@web/components/atoms/CoverArt';
import {
  fill,
  homeHref,
  journeyOf,
  journeyOfListing,
  lead,
  money,
  plural,
  shortDay,
  shownCity,
  stayOf,
  T,
} from '@web/lib/searchQuery';

/** What to check on the way to a home, and its way on Google Maps for the exact time (ADR 178). */
function JourneyNote({ note }: { note: { advice: string[]; maps: string | null } }) {
  return (
    <p class="journey-note">
      {note.advice.length ? <span>{note.advice.join(' ')}</span> : null}
      {note.maps ? (
        <a href={note.maps} target="_blank" rel="noopener noreferrer">
          {T().directions}
        </a>
      ) : null}
    </p>
  );
}

/** A home of the results (the site's former search.js's homeCard): its cover, title, rating, city, price and total, or its free stays. */
export function SearchHomeCard({
  listing: l,
  total,
  query: q,
  windows,
}: {
  listing: any;
  total: any;
  query: any;
  windows: any[] | null;
}) {
  const W = T();
  const href = homeHref(l, q);
  const body = (
    <>
      <div class="cover">
        <CoverArt url={l.photos && l.photos[0] && l.photos[0].url} scene={sceneOf(l.id)} />
        {l.example ? <span class="badge">{W.exampleW}</span> : null}
        {l.verified ? <span class="badge verified">{W.verifiedW}</span> : null}
      </div>
      <div class="row">
        <h3>{l.title}</h3>
        {l.rating && l.rating.count ? (
          <span class="rate">
            {l.rating.overall.toLocaleString(W.locale, { maximumFractionDigits: 1 })}
            <span class="muted">{` (${l.rating.count})`}</span>
          </span>
        ) : null}
      </div>
      <div class="sub">
        {[
          shownCity(l.city),
          plural(l.capacity, W.guests),
          typeof l.travelMinutes === 'number' && q.travel
            ? fill(l.travelEstimated ? W.journeyAbout : W.journeyAway, {
                minutes: l.travelMinutes,
                mode: W.modes[journeyOf(q.travel).mode],
              })
            : '',
        ]
          .filter(Boolean)
          .join(' · ')}
      </div>
      <div class="price tabular">
        {l.free ? (
          <b>{W.freeW}</b>
        ) : (
          <>
            <b>{money(l.nightlyPrice, l.currency)}</b> <span class="muted">{W.aNight}</span>
          </>
        )}
        {total ? (
          <span class="total">
            {fill(W.total, {
              total: money(total.total, total.currency || l.currency),
              nights: plural(total.nights, W.nights),
            })}
          </span>
        ) : null}
      </div>
    </>
  );
  const note = q.travel && typeof l.travelMinutes === 'number' ? journeyOfListing(l) : null;
  // A card with free dates or a journey holds links of its own: the card is no link itself, its title is.
  if (windows || note)
    return (
      <li>
        <div class="card flexible-card">
          <a class="card-link" href={href}>
            {body}
          </a>
          {windows ? (
            <ul class="windows" aria-label={W.freeDates}>
              {windows.map(w => (
                <li key={w.checkIn}>
                  <a href={`../listing/${lead()}${stayOf({ ...q, ...w })}#${encodeURIComponent(l.id)}`}>
                    {fill(W.window, { from: shortDay(w.checkIn), to: shortDay(w.checkOut) })}
                    {w.total !== undefined ? <b>{` · ${money(w.total, w.currency || l.currency)}`}</b> : null}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
          {note ? <JourneyNote note={note} /> : null}
        </div>
      </li>
    );
  return (
    <li>
      <a class="card" href={href}>
        {body}
      </a>
    </li>
  );
}
