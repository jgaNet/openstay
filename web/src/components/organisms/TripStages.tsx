import { Button } from '@web/components/atoms/Button';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { TripStageItem } from '@web/components/organisms/TripStageItem';
import { useBusy } from '@web/hooks/useBusy';
import { fill, words } from '@web/lib/akoste';
import { locate } from '@web/lib/akosteMap';
import {
  housed,
  idleStages,
  nextStageDates,
  plural,
  stepsOf,
  through,
  uncoveredNights,
  type Trip,
} from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

/**
 * A stage added: a place, found on the map by its name when it can be, and its nights within the trip's dates — the first nights
 * no stage covers yet, until the next stage. Said in the sheet of what to add, or in the trip that has no stage yet.
 */
export function AddStageForm({ trip }: { trip: Trip }) {
  const T = words();
  const [busy, run] = useBusy();
  const next = nextStageDates(trip);
  const submit = (e: Event) => {
    e.preventDefault();
    useAlert.getState().hide();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const body = {
      place: { name: String(f.get('place') || ''), lat: null as number | null, lng: null as number | null },
      checkIn: String(f.get('checkIn') || ''),
      checkOut: String(f.get('checkOut') || ''),
    };
    void run(async () => {
      const at = await locate(body.place.name);
      if (at) body.place = { name: body.place.name, lat: at.latitude, lng: at.longitude };
      const { command, auth, reread } = useTrip.getState();
      if (await command!(`/trips/${encodeURIComponent(trip.id)}/stages`, { body, auth })) {
        useTrip.getState().closeSheet();
        await reread(T.stageAdded);
      }
    });
  };
  return (
    <form class="trip-form trip-add-stage" id="add-stage" aria-label={T.addStage} onSubmit={submit}>
      <div class="field">
        <label for="stage-place">{T.stagePlace}</label>
        <input type="text" id="stage-place" name="place" required maxLength={200} />
      </div>{' '}
      <div class="trip-row">
        <div class="field">
          <label for="stage-in">{T.stageIn}</label>
          <input
            type="date"
            id="stage-in"
            name="checkIn"
            required
            min={trip.from}
            max={trip.to}
            defaultValue={next.checkIn}
            key={'in-' + next.checkIn}
          />
        </div>{' '}
        <div class="field">
          <label for="stage-out">{T.stageOut}</label>
          <input
            type="date"
            id="stage-out"
            name="checkOut"
            required
            min={trip.from}
            max={trip.to}
            defaultValue={next.checkOut}
            key={'out-' + next.checkOut}
          />
        </div>
      </div>{' '}
      <Button type="submit" class={trip.stages.length ? 'pill-btn' : 'pill-btn primary'} busy={busy}>
        {T.addStage}
      </Button>
    </form>
  );
}

/**
 * Where the trip stands: how ready it is, and its first gesture still to make — a stage, a stay, things to do, the group — that
 * the button makes.
 */
function TripProgress({ trip }: { trip: Trip }) {
  const T = words();
  const steps = stepsOf(trip);
  const done = steps.filter(step => step.done).length;
  const next = steps.find(step => !step.done)?.key ?? null;
  const percent = Math.round((done / steps.length) * 100);
  const go = () => {
    useAlert.getState().hide();
    const { openSheet, showStays } = useTrip.getState();
    if (next === 'stages') openSheet({ day: null, stageId: null, mode: 'stage' });
    if (next === 'stays') {
      const stage = trip.stages.find(s => !housed(s));
      if (stage) showStays(stage.id);
    }
    if (next === 'activities') {
      const stage = idleStages(trip)[0];
      if (stage) openSheet({ day: stage.checkIn, stageId: stage.id, mode: 'menu' });
    }
    if (next === 'group') {
      useTrip.setState({ groupOpen: true, inviteAsked: true });
    }
  };
  return (
    <div class="trip-progress" data-progress={percent}>
      <span>{fill(T.readyAt, { n: percent })}</span>{' '}
      <span
        class="trip-bar"
        role="progressbar"
        aria-label={T.readyLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <i style={{ width: `${percent}%` }} />
      </span>{' '}
      {next ? (
        <button type="button" class="link-btn" data-go={next} onClick={go}>
          {T.todoNext[next]}
        </button>
      ) : (
        <b class="trip-ready">{T.allReady}</b>
      )}
    </div>
  );
}

/**
 * The trip's stages, as a thread: how ready the trip is, each stage with where it sleeps and what is done there, the whole
 * trip's route (ADR 191), and a stage to add at the end — said at once when the trip has none.
 */
export function TripRouteTab({ trip }: { trip: Trip }) {
  const T = words();
  const journey = trip.stages.length > 1 ? through(trip.stages.map(stage => stage.place)) : null;
  const gaps = uncoveredNights(trip).length;
  if (!trip.stages.length)
    return (
      <div class="trip-first">
        <h2 id="stages-title">{T.firstStage}</h2> <p class="muted">{T.firstStageHint}</p> <AddStageForm trip={trip} />
      </div>
    );
  return (
    <>
      <h2 id="stages-title" class="sr-only">
        {T.stages}
      </h2>
      <TripProgress trip={trip} />{' '}
      <ol class="trip-rail">
        {trip.stages.map((stage, i) => (
          <TripStageItem key={stage.id} trip={trip} stage={stage} index={i} />
        ))}
        <li class="trip-rail-gap">
          <button
            type="button"
            class="trip-gap"
            data-action="add-stage"
            onClick={() => {
              useAlert.getState().hide();
              useTrip.getState().openSheet({ day: null, stageId: null, mode: 'stage' });
            }}
          >
            <span>{gaps ? plural(gaps, T.stepStagesGap) : T.anotherStage}</span> <b>+ {T.add}</b>
          </button>
        </li>
      </ol>{' '}
      {journey && (
        <p class="trip-journey">
          <RouteLink
            href={journey}
            text={T.journeyRoute.replace('{n}', String(trip.stages.length))}
            data-journey-route=""
          />
        </p>
      )}
    </>
  );
}
