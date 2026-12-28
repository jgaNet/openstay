import { useState } from 'preact/hooks';

import { BusyButton } from '@web/components/atoms/BusyButton';
import { Scene, skyNow, type SkyNow } from '@web/components/molecules/TodayWeather';
import { TripDatePicks } from '@web/components/molecules/TripDatePicks';
import { shortDay } from '@web/lib/agenda';
import { S, words } from '@web/lib/akoste';
import { copyText } from '@web/lib/clipboard';
import { directions, pointOf, stayUrl } from '@web/lib/trip';
import {
  countdown,
  daysBetween,
  focusStage,
  initial,
  inOrder,
  stageState,
  type Stage,
  type StageState,
  type Trip,
  type TripNow,
} from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { useAlert } from '@web/stores/alert';
import { pageLink, useTravellerToday } from '@web/stores/travellerToday';

/** A stage's state in a few words: paid, to pay before its deadline, booked elsewhere, nowhere to sleep yet. */
export function stateWords(state: StageState): string {
  const W = todayWords();
  const locale = words().locale;
  switch (state.kind) {
    case 'paid':
      return W.state.paid;
    case 'toPay':
      return state.action ? W.state.action : W.state.toPay(state.dueBy ? S().when(state.dueBy, locale) : null);
    case 'paying':
      return W.state.paying;
    case 'requested':
      return W.state.requested;
    case 'booked':
      return state.mine ? W.state.booked : W.state.bookedByCompanion;
    case 'elsewhere':
      return W.state.elsewhere;
    case 'cancelled':
      return W.state.cancelled;
    default:
      return W.state.none;
  }
}

/** The member's own calendar link for the trip (GET /trips/{id}/calendar-link), asked for once, then its two ways to follow it. */
function CalendarLink({ trip }: { trip: Trip }) {
  const W = todayWords();
  const [url, setUrl] = useState<string | null>(null);
  if (!url)
    return (
      <BusyButton
        class="pill-btn tt-calendar"
        data-action="calendar"
        work={async () => {
          const { auth } = useTravellerToday.getState();
          const r = await S().call<{ url: string }>(`/trips/${encodeURIComponent(trip.id)}/calendar-link`, { auth });
          if (r.status === 200 && r.data) setUrl(new URL(r.data.url, new URL(String(S().api)).origin).href);
          else throw new Error('calendar');
        }}
      >
        {W.calendar}
      </BusyButton>
    );
  const webcal = url.replace(/^https?:/, 'webcal:');
  return (
    <span class="tt-calendar-links" data-calendar-links="">
      <a class="pill-btn primary" data-calendar="webcal" href={webcal}>
        {W.subscribe}
      </a>{' '}
      <a
        class="pill-btn"
        data-calendar="google"
        href={`https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}`}
        target="_blank"
        rel="noopener"
      >
        {W.google}
      </a>
    </span>
  );
}

/** The group's faces, and the invitation link shared (or copied) to bring someone along. */
function Group({ trip }: { trip: Trip }) {
  const W = todayWords();
  const [said, setSaid] = useState<string | null>(null);
  const names = trip.members.map(m => m.name || W.someone).join(', ');
  const invite = async () => {
    if (!trip.invitation) return;
    const link = new URL('../trips/join/#' + trip.invitation, location.href.split('#')[0]).href;
    const share = (navigator as Navigator & { share?: (data: ShareData) => Promise<void> }).share;
    if (share && matchMedia('(pointer: coarse)').matches) {
      try {
        await share.call(navigator, { title: trip.name, text: W.inviteText(trip.name), url: link });
        return;
      } catch {
        /* dismissed or refused: the link is copied instead */
      }
    }
    setSaid((await copyText(link)) ? W.inviteCopied : W.inviteFailed);
  };
  return (
    <div class="tt-group">
      <span class="tt-faces">
        <span class="sr-only">{W.groupOf(names)}</span>
        {trip.members.slice(0, 4).map(m => (
          <span key={m.accountId} class="tt-face" aria-hidden="true">
            {initial(m.name)}
          </span>
        ))}
        {trip.members.length > 4 && (
          <span class="tt-face more" aria-hidden="true">
            +{trip.members.length - 4}
          </span>
        )}
      </span>
      {trip.invitation && (
        <button type="button" class="pill-btn tt-invite" data-action="invite" onClick={() => void invite()}>
          {W.invite}
        </button>
      )}
      <span class="tt-said" role="status">
        {said}
      </span>
    </div>
  );
}

/** One stage of the trip, its dates and where it sleeps; with nowhere yet, the search of a place on its dates. */
function StageItem({ stage, state, focus }: { stage: Stage; state: StageState; focus: boolean }) {
  const W = todayWords();
  const locale = words().locale;
  const where =
    state.kind === 'elsewhere'
      ? state.elsewhere.name
      : stage.booking && state.kind !== 'cancelled'
        ? stage.booking.listingTitle
        : null;
  return (
    <li class={`tt-stage${focus ? ' focus' : ''}`} data-stage={stage.id} data-state={state.kind}>
      <span class="tt-stage-dates">
        {shortDay(stage.checkIn, locale, false)} → {shortDay(stage.checkOut, locale, false)} · {W.nights(stage.nights)}
      </span>
      <strong class="tt-stage-place">{stage.place.name}</strong>
      {where && <span class="tt-stage-where">{where}</span>}
      <span class="tt-state" data-state={state.kind}>
        {stateWords(state)}
      </span>
      {(state.kind === 'none' || state.kind === 'cancelled') && (
        <a class="tt-stage-find" href={stayUrl(stage)} data-nav-keep>
          {W.findStay} →
        </a>
      )}
    </li>
  );
}

/**
 * The trip at a glance: how far it is (« Demain, on part ! », « Jour 2 sur 8 »), its name, its dates, its nights, its group and the
 * invitation, each stage with where it sleeps, the next journey when it is known, and the trip in the traveller's calendar. On a
 * phone's first part (`compact`), only the countdown, the name and the stages in a row.
 */
/** The weather on the trip's card: the temperature now, the sky in words, the day's low and high. */
function HeroSky({ sky }: { sky: SkyNow }) {
  return (
    <p class="tt-hero-sky">
      <strong>{sky.temp}°</strong> <span>{sky.name}</span> <span class="tt-hero-sky-facts">{sky.facts}</span>
    </p>
  );
}

/** A date of the trip chosen in its calendar, sent at once (PATCH /trips/{id}): said changed, or the trip's refusal said. */
async function changeDates(tripId: string, change: { from?: string; to?: string }) {
  const { command, auth, reread } = useTravellerToday.getState();
  useAlert.getState().hide();
  if (!command) return;
  if (await command(`/trips/${encodeURIComponent(tripId)}`, { method: 'PATCH', body: change, auth })) {
    await reread();
    useAlert.getState().show('ok', todayWords().datesChanged);
  }
}

/**
 * The trip's own page, to change it (its stages, its group, its calendar), kept discreet: a small gear in the corner of the trip's
 * card. All the trips are one step further, from that page.
 */
function TripSettings({ trip }: { trip: Trip }) {
  const W = todayWords();
  return (
    <a
      class="tt-others"
      href={pageLink('trips/', {}, trip.id)}
      aria-label={W.tripSettings}
      title={W.tripSettings}
      data-nav-keep
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
      </svg>
    </a>
  );
}

export function TodayHero({ trip, now, compact = false }: { trip: Trip; now: TripNow; compact?: boolean }) {
  const W = todayWords();
  const locale = words().locale;
  const bookings = useTravellerToday(state => state.bookings);
  const leg = useTravellerToday(state => state.leg);
  const first = inOrder(trip)[0] ?? null;
  // Where the traveller sets out from, when they said it (the storm journey-ends): the first journey starts there.
  // Until they say it, their passport's city.
  const mine = useTravellerToday(state => trip.members.find(m => m.accountId === state.me));
  const home = useTravellerToday(state => state.home);
  const setOut = mine?.startPlace ?? (home ? { name: home } : null);
  const how = [mine?.startMode ? W.modes[mine.startMode] : null, mine?.startTime ? W.setOffAt(mine.startTime) : null]
    .filter(Boolean)
    .join(' · ');
  const focus = focusStage(trip, now);
  const stages = inOrder(trip);
  const nights = Math.max(0, daysBetween(trip.from, trip.to));
  const clock = countdown(trip, now.today);
  // How far the trip is (« C'est parti ! », « Plus que 5 jours », « Jour 2 sur 8 »): its days are said under its name, each touched
  // to change it.
  const eyebrow = W.countdown(clock);
  const dates = (
    <p class="tt-meta tt-dates-line">
      <TripDatePicks
        trip={trip}
        locale={locale}
        labels={{ from: W.changeStart, to: W.changeEnd }}
        onPick={change => void changeDates(trip.id, change)}
      />{' '}
      · {W.nights(nights)}
    </p>
  );
  // The card takes the sky of the moment where the trip is (its light, its weather, how warm it is); on a phone, a sentence for the
  // day under the trip's name. Without a forecast, the card as it is.
  const sky = skyNow(now);
  const line = compact ? (sky?.line ?? null) : null;
  if (compact)
    return (
      <section
        class={`tt-hero compact${sky ? ` has-sky ${sky.classes}` : ''}`}
        id="hero-short"
        aria-labelledby="trip-name-short"
        data-mood={sky?.mood}
      >
        {sky && <Scene mood={sky.mood} night={sky.night} />}
        <p class="tt-eyebrow" data-countdown={clock.kind}>
          <TripSettings trip={trip} />
          {eyebrow}
        </p>
        <h2 id="trip-name-short">{trip.name}</h2>
        {dates}
        {sky && <HeroSky sky={sky} />}
        {line && <p class="tt-hero-line">{line}</p>}
        {stages.length > 0 && (
          <ol class="tt-chips" aria-label={W.stageLabel}>
            {stages.map(stage => {
              const state = stageState(stage, bookings);
              return (
                <li
                  key={stage.id}
                  class={`tt-chip${focus?.id === stage.id ? ' focus' : ''}`}
                  data-stage={stage.id}
                  data-state={state.kind}
                >
                  <strong>{stage.place.name}</strong>
                  <span class="tt-state" data-state={state.kind}>
                    {state.kind === 'paid' || state.kind === 'booked' || state.kind === 'elsewhere'
                      ? W.nights(stage.nights)
                      : state.kind === 'toPay' && !state.action
                        ? W.state.toPay(null)
                        : stateWords(state)}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    );
  return (
    <section
      class={`tt-hero${sky ? ` has-sky ${sky.classes}` : ''}`}
      id="hero"
      aria-labelledby="hero-name"
      data-mood={sky?.mood}
    >
      {sky && <Scene mood={sky.mood} night={sky.night} />}
      <p class="tt-eyebrow" data-countdown={clock.kind}>
        <TripSettings trip={trip} />
        {eyebrow}
      </p>
      <h2 id="hero-name">{trip.name}</h2>
      <p class="tt-meta">
        <TripDatePicks
          trip={trip}
          locale={locale}
          labels={{ from: W.changeStart, to: W.changeEnd }}
          onPick={change => void changeDates(trip.id, change)}
        />{' '}
        · {W.nights(nights)} · {W.stages(trip.stages.length)} · {W.travellers(trip.members.length)}
      </p>
      {sky && <HeroSky sky={sky} />}
      <Group trip={trip} />
      {stages.length > 0 && (
        <ol class="tt-stages" aria-label={W.stageLabel}>
          {stages.map(stage => (
            <StageItem
              key={stage.id}
              stage={stage}
              state={stageState(stage, bookings)}
              focus={focus?.id === stage.id}
            />
          ))}
        </ol>
      )}
      {/* Before the trip, the next journey is the one to its first stage, from wherever the traveller is: the map asks for the way
          from here. Once on the road, the journey between two stages. */}
      {now.phase === 'before' && first ? (
        <p class="tt-leg" data-leg="first">
          <span>
            <strong>
              {setOut
                ? W.firstLegFrom(setOut.name, first.place.name, shortDay(first.checkIn, locale))
                : W.firstLeg(first.place.name, shortDay(first.checkIn, locale))}
            </strong>
            <span>{setOut ? how || W.firstLegFromFacts : W.firstLegFacts}</span>
          </span>
          <a
            class="tt-route"
            href={directions(setOut ? pointOf(setOut) : null, String(pointOf(first.place)))}
            target="_blank"
            rel="noopener"
          >
            {W.route}
          </a>
        </p>
      ) : (
        leg && (
          <p class="tt-leg" data-leg="">
            <span>
              <strong>{W.leg(leg.from.place.name, leg.to.place.name, shortDay(leg.to.checkIn, locale))}</strong>
              <span>{W.legFacts(leg.km, leg.minutes, leg.mode, leg.estimated)}</span>
            </span>
            <a
              class="tt-route"
              href={directions(pointOf(leg.from.place), String(pointOf(leg.to.place)))}
              target="_blank"
              rel="noopener"
            >
              {W.route}
            </a>
          </p>
        )
      )}
      <div class="tt-hero-actions">
        <a class="pill-btn primary tt-open" href={pageLink('trips/', {}, trip.id)} data-nav-keep>
          {/* A trip under way (from its first day) is changed; one still to come is prepared. */}
          {clock.kind === 'today' || clock.kind === 'day' ? W.editTrip : W.openTrip}
        </a>
        <CalendarLink trip={trip} />
      </div>
    </section>
  );
}
