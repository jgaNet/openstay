import { useEffect, useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { fill, S, words } from '@web/lib/akoste';
import { located, plural, stayUrl, type Stage, type Trip } from '@web/lib/trip';
import { useTrip } from '@web/stores/trip';

const HOUSE = 'M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-5h4v5';
/** How many homes a stage proposes, and how far around its point they are looked for. */
const SHOWN = 3;
const AROUND_KM = 15;

type Home = {
  id: string;
  title: string;
  city?: string;
  capacity?: number;
  nightlyPrice: number;
  free?: boolean;
  currency: string;
  photos?: { url: string }[];
  rating?: { overall: number; count: number } | null;
};
type Found = { kind: 'loading' } | { kind: 'read'; homes: Home[] } | { kind: 'error' };

/** A home's photo, or a house drawn when it has none or it does not load. */
function StayCover({ url }: { url?: string }) {
  const [broken, setBroken] = useState(false);
  return (
    <span class="trip-stay-cover">
      {url && !broken ? (
        <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <IconSvg path={HOUSE} />
      )}
    </span>
  );
}

/** The area `km` around a point, as GET /listings reads one (its four edges). */
function around(lat: number, lng: number, km: number): Record<string, string> {
  const r = (v: number) => String(Math.round(v * 1e6) / 1e6);
  const dLat = km / 111.195;
  const dLng = km / (111.195 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  return { south: r(lat - dLat), west: r(lng - dLng), north: r(lat + dLat), east: r(lng + dLng) };
}

/** The search of a stage's homes: around its point when it has one, else in its town; free on its nights, for the group. */
export function stayQuery(stage: Stage, guests: number): string {
  const where = located(stage.place) ? around(stage.place.lat, stage.place.lng, AROUND_KM) : { city: stage.place.name };
  return new URLSearchParams({
    ...where,
    checkIn: stage.checkIn,
    checkOut: stage.checkOut,
    guests: String(guests),
  }).toString();
}

/** A home's page, on the stage's nights and for the group: booked there, it is attached to the stage from the trip. */
const homeHref = (home: Home, stage: Stage, guests: number) =>
  `../listing/${S().keep ? S().keep + '&' : '?'}checkIn=${stage.checkIn}&checkOut=${stage.checkOut}&guests=${guests}#${encodeURIComponent(home.id)}`;

/**
 * Homes proposed for a stage with nowhere to sleep yet, in the trip itself: the first few free on its nights for the whole
 * group, around its place (GET /listings), each with its price for the stay and a link to book it; and the whole search.
 */
export function TripStayOptions({ trip, stage }: { trip: Trip; stage: Stage }) {
  const T = words();
  const open = useTrip(state => !!state.staysOpen[stage.id]);
  const [found, setFound] = useState<Found | null>(null);
  const guests = Math.max(1, trip.members.length);
  const query = stayQuery(stage, guests);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setFound({ kind: 'loading' });
    S()
      .call<Home[]>(`/listings?${query}`, { auth: useTrip.getState().auth })
      .then(
        ({ status, data }) =>
          live &&
          setFound(
            status === 200 && Array.isArray(data) ? { kind: 'read', homes: data.slice(0, SHOWN) } : { kind: 'error' },
          ),
        () => live && setFound({ kind: 'error' }),
      );
    return () => {
      live = false;
    };
  }, [open, query]);

  if (!open || !found) return null;
  const nights = Math.max(1, stage.nights);
  return (
    <div class="trip-stays" data-stays={stage.id} aria-live="polite">
      <h3>{fill(T.staysTitle, { place: stage.place.name })}</h3>
      <p class="muted">
        {fill(T.staysFor, { guests: plural(guests, T.guestsCount), nights: plural(nights, T.nightsCount) })}
      </p>{' '}
      {found.kind === 'loading' && <p class="muted">{T.staysLoading}</p>}
      {found.kind === 'error' && <p class="alert error">{T.network}</p>}
      {found.kind === 'read' && !found.homes.length && (
        <p class="muted" data-stays-none>
          {fill(T.staysNone, { place: stage.place.name })}
        </p>
      )}
      {found.kind === 'read' && found.homes.length > 0 && (
        <ul class="trip-stay-list">
          {found.homes.map(home => (
            <li key={home.id}>
              <a class="trip-stay" href={homeHref(home, stage, guests)} data-home={home.id} data-nav-keep>
                <StayCover url={home.photos?.[0]?.url} />
                <span class="trip-stay-body">
                  <strong>{home.title}</strong>
                  <span class="muted">
                    {[
                      home.city,
                      home.rating && home.rating.count
                        ? `★ ${home.rating.overall.toLocaleString(T.locale, { maximumFractionDigits: 1 })} (${home.rating.count})`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <span class="trip-stay-price">
                    {home.free ? (
                      <b>{T.staysFree}</b>
                    ) : (
                      <>
                        <b>{S().money(home.nightlyPrice * nights, home.currency, T.locale)}</b>{' '}
                        <span class="muted">
                          {fill(T.staysTotal, { night: S().money(home.nightlyPrice, home.currency, T.locale) })}
                        </span>
                      </>
                    )}
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}{' '}
      <p class="trip-stays-more">
        <a class="link-btn" href={stayUrl(stage)} data-nav-keep data-stays-all>
          {T.staysAll}
        </a>
      </p>
    </div>
  );
}
