import { useEffect, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { Stars } from '@web/components/organisms/TripReview';
import { AccountColumn } from '@web/components/templates/AccountColumn';
import { S, words } from '@web/lib/akoste';
import { KIND_ICONS, kindOf } from '@web/lib/trip';
import { oneDecimal, reviewWords } from '@web/lib/tripReviewWords';

type SharedTrip = {
  name: string;
  from: string;
  to: string;
  stages: { place: string; checkIn: string; checkOut: string; nights: number }[];
  visits: {
    day: string;
    time: string | null;
    title: string;
    kind: string | null;
    place: string | null;
    done: boolean;
  }[];
  members: number;
  reviews: { rating: number; comment: string | null; at: string; author: string | null }[];
  rating: { average: number; count: number } | null;
};
type State = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'read'; trip: SharedTrip };

/**
 * A trip shared by its group (the storm trip-review): the link's key is the hash (#<key>), read without signing in (GET
 * /trips/shared/{key}); its stages, what was done day by day, the group's reviews and their average. Nothing of a booking, a
 * price, an address or an account.
 */
export default function TripSharedPage() {
  const T = words();
  const W = reviewWords();
  const key = decodeURIComponent(location.hash.slice(1));
  const [state, setState] = useState<State>(() =>
    !key
      ? { kind: 'error', message: W.noKey }
      : !S().api
        ? { kind: 'error', message: T.prelaunch }
        : { kind: 'loading' },
  );
  useEffect(() => {
    if (!key || !S().api) return;
    let gone = false;
    S()
      .call<SharedTrip>('/trips/shared/' + encodeURIComponent(key))
      .catch(() => ({ status: 0, data: null }))
      .then(({ status, data }) => {
        if (gone) return;
        if (status === 404) setState({ kind: 'error', message: W.gone });
        else if (status !== 200 || !data) setState({ kind: 'error', message: T.network });
        else {
          setState({ kind: 'read', trip: data });
          document.title = `${data.name} · Akoste`;
        }
      });
    return () => {
      gone = true;
    };
  }, []);

  const day = (d: string) => S().day(d, T.locale);
  const days =
    state.kind === 'read'
      ? [...new Set(state.trip.visits.map(v => v.day))].sort().map(d => ({
          day: d,
          visits: state.trip.visits
            .filter(v => v.day === d)
            .sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '') || a.title.localeCompare(b.title)),
        }))
      : [];
  return (
    <AccountColumn>
      <div id="shared-body" class="trip-shared">
        {state.kind === 'loading' && <p class="muted">{T.loading}</p>}
        {state.kind === 'error' && <p class="alert error">{state.message}</p>}
        {state.kind === 'read' && (
          <>
            <p class="muted">{W.sharedBy(state.trip.members)}</p>
            <h1>{state.trip.name}</h1>
            <p class="lede">
              {W.dates(day(state.trip.from), day(state.trip.to))}
              {state.trip.rating && state.trip.rating.count > 0 && (
                <span class="trip-shared-rating" data-rating>
                  {' '}
                  · <Stars value={state.trip.rating.average} label={W.reviews} />{' '}
                  {W.average(oneDecimal(state.trip.rating.average), state.trip.rating.count)}
                </span>
              )}
            </p>
            {state.trip.stages.length > 0 && (
              <section aria-labelledby="shared-stages">
                <h2 id="shared-stages">{W.stages}</h2>
                <ol class="trip-shared-stages">
                  {state.trip.stages.map(s => (
                    <li key={s.place + s.checkIn}>
                      <b>{s.place}</b>{' '}
                      <span class="muted">
                        {day(s.checkIn)} · {W.nights(s.nights)}
                      </span>
                    </li>
                  ))}
                </ol>
              </section>
            )}
            {days.length > 0 && (
              <section aria-labelledby="shared-visits">
                <h2 id="shared-visits">{W.visits}</h2>
                {days.map(d => (
                  <div class="trip-shared-day" key={d.day}>
                    <h3>{day(d.day)}</h3>
                    <ul>
                      {d.visits.map(v => (
                        <li key={v.title + v.time} data-done={v.done ? 'true' : undefined}>
                          <span class="trip-shared-time">{v.time ?? W.allDay}</span>
                          <IconSvg path={KIND_ICONS[kindOf({ kind: v.kind ?? undefined })]} />
                          <span>
                            <b>{v.title}</b>
                            {v.place && <span class="muted"> · {v.place}</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </section>
            )}
            <section aria-labelledby="shared-reviews">
              <h2 id="shared-reviews">{W.reviews}</h2>
              {state.trip.reviews.length === 0 ? (
                <p class="muted">{W.noReview}</p>
              ) : (
                <ul class="trip-shared-reviews">
                  {state.trip.reviews.map((r, i) => (
                    <li key={i}>
                      <p>
                        <b>{r.author ?? W.anonymous}</b> <Stars value={r.rating} label={W.star(r.rating)} />
                      </p>
                      {r.comment && <p class="trip-review-comment">{r.comment}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <p class="actions">
              <a class="pill-btn primary" href="../../" data-nav-keep>
                {W.plan}
              </a>
            </p>
          </>
        )}
      </div>
    </AccountColumn>
  );
}
