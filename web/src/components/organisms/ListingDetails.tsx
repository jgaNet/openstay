import { useEffect, useState } from 'preact/hooks';

import { CoverArt, sceneOf } from '@web/components/atoms/CoverArt';
import { LineBreaks } from '@web/components/atoms/LineBreaks';
import { MapBox } from '@web/components/atoms/MapBox';
import { PhotoGallery } from '@web/components/molecules/PhotoGallery';
import { ListingTrust } from '@web/components/organisms/ListingTrust';
import { S, words } from '@web/lib/akoste';

const plural = (n: number, word: string) => `${n} ${n > 1 ? word : word.replace(/s$/, '')}`;

/** Where the home is and what kind of place it is (ADR 122), family by family, labelled by Akoste; a setting proposed too (ADR 124). */
function ListingSettings({ listing }: { listing: any }) {
  const T = words();
  const [families, setFamilies] = useState<{ label: string; chosen: string[] }[]>([]);
  useEffect(() => {
    const names: string[] = listing.settings || [];
    const proposed: any[] = listing.proposedSettings || [];
    if (!names.length && !proposed.length) return;
    S()
      .call<any[]>('/listing-settings', { language: T.locale })
      .then(r => {
        if (r.status !== 200 || !r.data) return;
        setFamilies(
          r.data
            .map(f => ({
              label: f.label,
              chosen: [
                ...f.settings.filter((x: any) => names.includes(x.name)).map((x: any) => x.label),
                ...proposed.filter(p => p.family === f.family).map(p => p.wording),
              ],
            }))
            .filter(f => f.chosen.length),
        );
      })
      .catch(() => undefined);
  }, [listing]);
  return (
    <div id="settings">
      {families.map(f => (
        <>
          <h3>{f.label}</h3>
          <ul class="chips-list">
            {f.chosen.map(x => (
              <li>{x}</li>
            ))}
          </ul>
        </>
      ))}
    </div>
  );
}

/** What travellers said of their stays (GET /listings/{id}/reviews), and the host's replies. */
function ListingReviews({ id }: { id: string }) {
  const T = words();
  const [reviews, setReviews] = useState<any[]>([]);
  useEffect(() => {
    S()
      .call<any[]>('/listings/' + encodeURIComponent(id) + '/reviews')
      .then(r => {
        if (r.status === 200 && Array.isArray(r.data) && r.data.length) setReviews(r.data);
      })
      .catch(() => undefined);
  }, [id]);
  const avg = (x: any) =>
    ((x.cleanliness + x.accuracy + x.communication) / 3).toLocaleString(T.locale, { maximumFractionDigits: 1 });
  return (
    <section id="reviews">
      {reviews.length ? <h3>{T.reviewsTitle}</h3> : null}
      {reviews.map((x, i) => (
        <article key={i} class="review">
          <div class="muted small">{`★ ${avg(x)} · ${S().day(x.createdAt, T.locale)}`}</div>
          <p>{x.comment}</p>
          {x.reply ? (
            <p class="reply">
              <b>{T.hostReply}</b> {x.reply.text}
            </p>
          ) : null}
        </article>
      ))}
    </section>
  );
}

/**
 * What the host declared of a listing (the site's former listing.js): its title and rating, its photos, its description, its facts, its
 * amenities, its settings, its house rules, the tourist tax, where it is, the reviews, and why one can book in confidence.
 */
export function ListingDetails({
  listing: l,
  id,
  eventLabels,
}: {
  listing: any;
  id: string;
  eventLabels: Map<string, string>;
}) {
  const T = words();
  const money = (c: number) => S().money(c, l.currency, T.locale);
  // An event venue is let by the day for the people it receives, and may sleep some of them (the event-venues storm).
  const venue = l.eventVenue || null;
  const facts = [
    venue ? T.venue.attendees.replace('{n}', venue.attendees) : plural(l.capacity, T.guests),
    venue
      ? T.venue.events.replace('{list}', () => venue.eventTypes.map((t: string) => eventLabels.get(t) || t).join(', '))
      : '',
    venue && venue.deposit ? T.venue.deposit.replace('{amount}', money(venue.deposit)) : '',
    // The bedrooms, beds and bathrooms its host counted; none shown while not counted.
    ...['bedrooms', 'beds', 'bathrooms']
      .filter(k => typeof l[k] === 'number')
      .map(k => `${l[k]} ${T.rooms[k][l[k] > 1 ? 1 : 0]}`),
    // A listing hosted for free asks no price: it says so, and how long a stay it takes (the free-hosting storm).
    l.free ? T.free.replace('{n}', l.freeMaxNights) : `${money(l.nightlyPrice)} ${T.perNight}`,
    l.free ? '' : l.cleaningFee ? `${T.cleaning} ${money(l.cleaningFee)}` : T.noCleaning,
    l.minNights || l.maxNights
      ? T.stayLimits.replace('{min}', l.minNights || 1).replace('{max}', l.maxNights || '∞')
      : '',
    T.policy[l.cancellationPolicy] || l.cancellationPolicy,
    T.mode[l.bookingMode] || l.bookingMode,
    l.verified ? T.verified : '',
  ].filter(Boolean);
  const rules = l.houseRules
    ? [
        l.houseRules.pets ? T.rules.pets : T.rules.noPets,
        l.houseRules.smoking ? T.rules.smoking : T.rules.noSmoking,
        l.houseRules.events ? T.rules.events : T.rules.noEvents,
        T.rules.times.replace('{in}', l.houseRules.checkInFrom).replace('{out}', l.houseRules.checkOutBefore),
      ]
    : [];
  return (
    <>
      <div class="listing-head">
        <div>
          <h1>
            {l.title}
            {l.example ? (
              <>
                {' '}
                <span class="badge inline-badge">{T.example}</span>
              </>
            ) : null}
          </h1>
          <p class="muted">
            {`${l.city}, ${l.country} · `}
            {l.rating && l.rating.count ? (
              <span class="rate">
                {`★ ${l.rating.overall.toLocaleString(T.locale, { maximumFractionDigits: 1 })} `}
                <span class="muted">{`(${plural(l.rating.count, T.reviews)})`}</span>
              </span>
            ) : (
              <span class="muted">{T.noReviews}</span>
            )}
          </p>
        </div>
      </div>
      {l.example ? <p class="alert notice">{T.exampleListing}</p> : null}
      {l.status === 'draft' ? (
        <p class="alert notice">{T.preview}</p>
      ) : l.status !== 'published' ? (
        <p class="alert notice">{T.notPublished}</p>
      ) : null}
      {l.photos && l.photos.length ? (
        <PhotoGallery photos={l.photos} alt={l.title} />
      ) : (
        <div class="cover listing-cover">
          <CoverArt scene={sceneOf(l.id)} />
        </div>
      )}
      <p class="desc">
        <LineBreaks text={l.description} />
      </p>
      <ul class="facts-list">
        {facts.map(f => (
          <li>{f}</li>
        ))}
      </ul>
      {l.amenities && l.amenities.length ? (
        <>
          <h3>{T.amenities}</h3>
          <ul class="chips-list">
            {l.amenities.map((a: string) => (
              <li>{T.amenity[a] || a}</li>
            ))}
          </ul>
        </>
      ) : null}
      <ListingSettings listing={l} />
      {rules.length ? (
        <>
          <h3>{T.houseRules}</h3>
          <ul class="facts-list">
            {rules.map(x => (
              <li>{x}</li>
            ))}
          </ul>
        </>
      ) : null}
      {l.touristTax ? <p class="muted small">{T.touristTax.replace('{amount}', money(l.touristTax))}</p> : null}
      {l.location ? (
        <>
          <h3>{T.where}</h3>
          {/* The home's point as the API answers it: to within a hundred metres for anyone but its host (ADR 115). */}
          <MapBox
            class="place-map"
            id="place-map"
            draw={box => (window as any).AkosteMap?.place(box, { ...l.location })}
          />
        </>
      ) : null}
      <ListingReviews id={id} />
      <ListingTrust listing={l} id={id} />
    </>
  );
}
