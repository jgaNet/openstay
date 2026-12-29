import { longDay, shortDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { directions } from '@web/lib/trip';
import { stageState, type HouseRules, type MyBooking, type Stage, type TripNow } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { pageLink, useTravellerToday } from '@web/stores/travellerToday';

/** The hour of an instant in a zone (« 16:00 »), as the page's language writes it. */
const hourIn = (instant: string, timeZone: string, locale: string): string | null => {
  const at = new Date(instant);
  if (Number.isNaN(at.getTime())) return null;
  try {
    return at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', timeZone });
  } catch {
    return null;
  }
};

/** The house rules of the stay, folded: pets, smoking, events, and the hours. */
function Rules({ rules }: { rules: HouseRules }) {
  const W = todayWords();
  return (
    <details class="tt-rules" data-rules="">
      <summary>{W.rules}</summary>
      <ul>
        <li>{rules.pets ? W.rule.pets : W.rule.noPets}</li>
        <li>{rules.smoking ? W.rule.smoking : W.rule.noSmoking}</li>
        <li>{rules.events ? W.rule.events : W.rule.noEvents}</li>
        <li>{W.rule.times(rules.checkInFrom, rules.checkOutBefore)}</li>
      </ul>
    </details>
  );
}

/**
 * The arrival at the stay to come (or the stay under way): when to arrive and leave, the place, the host's instructions once the API
 * gives them (GET /bookings/{id}/arrival-instructions, from the day before), the way there, a word to the host, the house rules, and
 * the booking's page for a problem on site (its claims) or to confirm the arrival. Nights booked elsewhere show what the traveller
 * noted of them. Nothing to tell, nothing shown.
 */
/**
 * Whether there is an arrival to tell at a stage: a stay booked here and confirmed, or a place booked elsewhere with something said
 * of it. A booking cancelled, lost or still asked is none: what is left to do there is to find where to sleep.
 */
export function hasArrival(stage: Stage | null, bookings: MyBooking[]): boolean {
  if (!stage) return false;
  const state = stageState(stage, bookings);
  if (state.kind === 'elsewhere') {
    const { name, address, reference } = state.elsewhere;
    return Boolean(name || address || reference);
  }
  const booking = stage.booking ? bookings.find(b => b.id === stage.booking!.id) : undefined;
  return Boolean(booking && booking.status === 'confirmed' && !stage.booking!.cancelled);
}

export function TodayArrival({ stage, now }: { stage: Stage | null; now: TripNow }) {
  const W = todayWords();
  const locale = words().locale;
  const bookings = useTravellerToday(state => state.bookings);
  const listings = useTravellerToday(state => state.listings);
  const arrival = useTravellerToday(state => state.arrival);
  if (!stage || !hasArrival(stage, bookings)) return null;
  const state = stageState(stage, bookings);
  if (state.kind === 'elsewhere') {
    const { name, address, reference } = state.elsewhere;
    if (!name && !address && !reference) return null;
    return (
      <section class="today-card tt-arrival" id="arrival" aria-labelledby="arrival-title" data-elsewhere="">
        <h2 id="arrival-title">{W.elsewhereTitle(stage.place.name)}</h2>
        <p class="muted">{W.elsewhereNote}</p>
        <dl class="tt-facts">
          {name && (
            <div>
              <dt>{W.stay}</dt>
              <dd>{name}</dd>
            </div>
          )}
          {address && (
            <div>
              <dt>{W.address}</dt>
              <dd>{address}</dd>
            </div>
          )}
          {reference && (
            <div>
              <dt>{W.reference}</dt>
              <dd>{reference}</dd>
            </div>
          )}
        </dl>
        {address && (
          <p class="tt-actions">
            <a class="pill-btn" href={directions(null, address)} target="_blank" rel="noopener">
              {W.route}
            </a>
          </p>
        )}
      </section>
    );
  }
  const booking = stage.booking ? bookings.find(b => b.id === stage.booking!.id) : undefined;
  if (!booking || booking.status !== 'confirmed') return null;
  const listing = listings[booking.listingId];
  const title = listing?.title ?? stage.booking?.listingTitle ?? W.aPlace;
  const staying = stage.checkIn < now.today && now.today < stage.checkOut;
  const onSite = stage.checkIn <= now.today && now.today < stage.checkOut;
  const rules = booking.houseRules;
  const read = arrival.kind === 'read' ? arrival.a : null;
  const arrives = read ? hourIn(read.arrivesAt, read.timeZone, locale) : (rules?.checkInFrom ?? null);
  const point = listing?.location ? `${listing.location.latitude},${listing.location.longitude}` : null;
  return (
    <section class="today-card tt-arrival" id="arrival" aria-labelledby="arrival-title" data-booking={booking.id}>
      <div class="today-card-head">
        <h2 id="arrival-title">{staying ? W.stayTitle(stage.place.name) : W.arrivalTitle(stage.place.name)}</h2>
        <span class="muted">{longDay(stage.checkIn, locale)}</span>
      </div>
      <dl class="tt-facts">
        <div>
          <dt>{W.stay}</dt>
          <dd>
            {title}
            {listing?.city ? <span class="muted"> · {listing.city}</span> : null}
          </dd>
        </div>
        {arrives && !staying && (
          <div>
            <dt>{W.arrive}</dt>
            <dd>{W.arriveFrom(arrives)}</dd>
          </div>
        )}
        <div>
          <dt>{W.leave}</dt>
          <dd>
            {rules
              ? W.leaveBefore(rules.checkOutBefore, shortDay(stage.checkOut, locale))
              : W.leaveOn(shortDay(stage.checkOut, locale))}
          </dd>
        </div>
      </dl>
      <div class="tt-instructions" data-instructions={arrival.kind}>
        <h3>{W.instructions}</h3>
        {read ? (
          read.instructions ? (
            <p class="tt-pre">{read.instructions}</p>
          ) : (
            <p class="muted">{W.instructionsNone}</p>
          )
        ) : (
          <p class="muted">{W.instructionsLater}</p>
        )}
        {read?.localTips && (
          <details class="tt-tips">
            <summary>{W.tips}</summary>
            <p class="tt-pre">{read.localTips}</p>
          </details>
        )}
      </div>
      <p class="tt-actions">
        <a
          class="pill-btn primary"
          href={pageLink('messages/', { listing: booking.listingId, booking: booking.id })}
          data-nav-keep
        >
          {W.write}
        </a>{' '}
        {point && (
          <a class="pill-btn" href={directions(null, point)} target="_blank" rel="noopener" title={W.routeHint}>
            {W.route}
          </a>
        )}{' '}
        {read?.confirmable && (
          <a class="pill-btn" href={pageLink('bookings/', {}, booking.id)} data-nav-keep data-action="confirm">
            {W.confirm}
          </a>
        )}
      </p>
      {rules && <Rules rules={rules} />}
      <a class="tt-problem" href={pageLink('bookings/', {}, booking.id)} data-nav-keep>
        {onSite ? W.problem : W.seeBooking} →
      </a>
    </section>
  );
}
