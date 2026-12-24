import { IconSvg } from '@web/components/atoms/IconSvg';
import { TileMap } from '@web/components/molecules/TileMap';
import { TripOptionCard } from '@web/components/molecules/TripOptionCard';
import { TripVisitDays } from '@web/components/organisms/TripVisitDays';
import {
  colourOf,
  ROUTE_ICON,
  type PlannedDay,
  type PlannedStage,
  type PlannedTrip,
  type PlannedVisit,
  type Tiles,
  type TripHost,
} from '@web/lib/tripView';

export const elsewhereOf = (stage: PlannedStage) =>
  stage.bookedElsewhere && typeof stage.bookedElsewhere === 'object' ? stage.bookedElsewhere : null;
export const isBooked = (stage: PlannedStage): boolean =>
  Boolean((stage.booking && !stage.booking.cancelled) || elsewhereOf(stage));
export const within = (stage: PlannedStage) => (visit: PlannedVisit) =>
  visit.day >= stage.checkIn && visit.day < stage.checkOut;

/**
 * A stage of the trip, as the assistant's view draws it (`section.leg`): its dates, its details and its route asked or opened
 * through the host, how far its search was widened, where it sleeps — booked on Akoste, booked elsewhere, or the places free on
 * its dates, each a quote to ask — and its visits by day. The site's page draws a stage to change (TripStageItem: detaching a
 * booking, its packs of things to do, removing it); this one only shows and asks.
 */
export function TripLeg({
  stage,
  index,
  stages,
  visits,
  days,
  tiles,
  host,
}: {
  stage: PlannedStage;
  index: number;
  stages: PlannedStage[];
  visits: PlannedVisit[];
  days: PlannedDay[];
  tiles: Tiles | null;
  host: TripHost;
}) {
  const { t, long } = host;
  const elsewhere = elsewhereOf(stage);
  const mine = visits.filter(within(stage));
  const more = elsewhere ? [elsewhere.address, elsewhere.reference].filter(Boolean) : [];
  return (
    <section class="leg" data-stage={String(index)}>
      <h2>
        <span class={`dot ${colourOf(index)}`} aria-hidden="true" />
        <span>{t.stage(index + 1, stage.label)}</span>
      </h2>
      <p class="muted">{t.dates(long(stage.checkIn), long(stage.checkOut), Number(stage.nights))}</p>
      {/* The stage in detail, asked in the conversation: the route from the stage before, and each of its visits explained. */}
      <p class="stage-more">
        <button
          type="button"
          data-stage-more={String(index)}
          onClick={() =>
            void host.ask(
              t.stageAsk(
                index + 1,
                stage.label,
                long(stage.checkIn),
                long(stage.checkOut),
                index > 0 ? stages[index - 1].label : null,
                mine.map(visit => visit.title),
              ),
            )
          }
        >
          {t.stageMore}
        </button>
        {/* The route to the stage, from the stage before, or from where the person is for the first, opened on a map. */}
        {typeof stage.route === 'string' ? (
          <button
            type="button"
            class="route-stage"
            data-stage-route={String(index)}
            onClick={() => void host.open(stage.route!)}
          >
            {index > 0 && /[?&]origin=/.test(stage.route) ? t.routeFrom(stages[index - 1].label) : t.route}
          </button>
        ) : null}
      </p>
      {stage.widenedToKm ? (
        <p class="notice">{t.widenedKm(stage.widenedToKm)}</p>
      ) : stage.widenedTo ? (
        <p class="notice">{t.widenedArea}</p>
      ) : null}
      {stage.booking && stage.booking.cancelled ? <p class="notice warn">{t.bookingCancelled}</p> : null}
      {elsewhere ? (
        <p class="booked" data-elsewhere="">
          {t.bookedElsewhere(elsewhere.name)}
          {more.length ? <small>{more.join(' · ')}</small> : null}
        </p>
      ) : isBooked(stage) ? (
        <p class="booked">{t.booked(stage.booking!.listingTitle)}</p>
      ) : Array.isArray(stage.options) && stage.options.length ? (
        <div class="options">
          {stage.options.map(option => (
            <TripOptionCard
              key={option.id}
              option={option}
              host={host}
              onQuote={() =>
                void host.ask(t.ask(option.title, long(stage.checkIn), long(stage.checkOut)), {
                  listingId: option.id,
                  checkIn: stage.checkIn,
                  checkOut: stage.checkOut,
                })
              }
            />
          ))}
        </div>
      ) : (
        <p class="notice warn">{t.none}</p>
      )}
      {mine.length ? <h3>{t.visits}</h3> : null}
      {mine.length ? <TripVisitDays visits={mine} days={days} tiles={tiles} host={host} /> : null}
    </section>
  );
}

/** The whole trip (ADR 191): its stages on one map, numbered in their colours, and its route through them all, in order. */
export function TripJourney({ trip, tiles, host }: { trip: PlannedTrip; tiles: Tiles | null; host: TripHost }) {
  const { t } = host;
  const journey = trip.journey && typeof trip.journey === 'object' ? trip.journey : null;
  const legs =
    journey && Array.isArray(journey.points)
      ? journey.points.filter(point => point && Number.isFinite(point.lat) && Number.isFinite(point.lng))
      : [];
  if (!journey || !(typeof journey.route === 'string' || legs.length > 1)) return null;
  return (
    <section class="journey" data-journey="">
      <h2>{t.journey}</h2>
      {tiles && legs.length > 1 ? (
        <TileMap points={legs} tiles={tiles} label={t.journeyMap(legs.map(point => `${point.n}. ${point.label}`))} />
      ) : null}
      {typeof journey.route === 'string' ? (
        <button
          type="button"
          class="journey-route"
          data-journey-route=""
          onClick={() => void host.open(journey.route!)}
        >
          <IconSvg path={ROUTE_ICON} />
          {t.journeyRoute(trip.stages.length)}
        </button>
      ) : null}
    </section>
  );
}
