import { useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { IconSvg } from '@web/components/atoms/IconSvg';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { TripStageItem } from '@web/components/organisms/TripStageItem';
import { useBusy } from '@web/hooks/useBusy';
import { fill, words } from '@web/lib/akoste';
import { locate } from '@web/lib/akosteMap';
import {
  directions,
  endsOf,
  housed,
  idleStages,
  JOURNEY_MODES,
  journeyOf,
  nextStageDates,
  plural,
  pointOf,
  stepsOf,
  uncoveredNights,
  type Place,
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

const PENCIL = 'M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z';
const PLUS = 'M12 5v14M5 12h14';

/**
 * Where the one reading sets out from, at the head of the thread, or where they go after, at its end (the storm journey-ends): their
 * own place, how they travel and at what time they set off, said with the way to the first stage or from the last, and changed in
 * place — a city, found on the map by its name when it can be (emptied, it is forgotten), a way to travel, a time. Until they say
 * it, their passport's city stands in, said as such; with neither, it is asked as a question.
 */
function JourneyEnd({ trip, which }: { trip: Trip; which: 'start' | 'end' }) {
  const T = words();
  const me = useTrip(state => state.me);
  const home = useTrip(state => state.home ?? null);
  const [editing, setEditing] = useState(false);
  const [busy, run] = useBusy();
  const ends = endsOf(trip, me, home);
  const start = which === 'start';
  const place = start ? ends.startPlace : ends.endPlace;
  const mode = start ? ends.startMode : ends.endMode;
  const time = start ? ends.startTime : ends.endTime;
  const fromPassport = start ? ends.startFromPassport : ends.endFromPassport;
  const stage = start ? trip.stages[0] : trip.stages[trip.stages.length - 1];
  const route =
    place && stage && pointOf(place) && pointOf(stage.place)
      ? start
        ? directions(pointOf(place), pointOf(stage.place)!)
        : directions(pointOf(stage.place), pointOf(place)!)
      : null;
  const save = (e: Event) => {
    e.preventDefault();
    useAlert.getState().hide();
    const f = new FormData(e.currentTarget as HTMLFormElement);
    const name = String(f.get('place') || '').trim();
    const chosenMode = String(f.get('mode') || '') || null;
    const chosenTime = String(f.get('time') || '') || null;
    void run(async () => {
      let given: Place | null = null;
      if (name) {
        const kept = place && place.name === name && pointOf(place) !== name ? place : null;
        const at = kept ? null : await locate(name);
        given = kept
          ? { name, lat: kept.lat ?? null, lng: kept.lng ?? null }
          : at
            ? { name, lat: at.latitude, lng: at.longitude }
            : { name, lat: null, lng: null };
      }
      const body = start
        ? { startPlace: given, startMode: chosenMode, startTime: chosenTime }
        : { endPlace: given, endMode: chosenMode, endTime: chosenTime };
      const { command, auth, reread } = useTrip.getState();
      const path = `/trips/${encodeURIComponent(trip.id)}/members/me`;
      if (await command!(path, { method: 'PATCH', body, auth })) {
        setEditing(false);
        await reread(T.endsSaved);
      }
    });
  };
  const label = start ? T.startPlace : T.endPlace;
  const how = [mode ? T.modes?.[mode] : null, time ? fill(T.setOffAt, { time }) : null].filter(Boolean).join(' · ');
  return (
    <li class={`trip-rail-end ${place ? 'set' : 'unset'}`} data-end={which}>
      {editing ? (
        <form class="trip-end-form" aria-label={label} onSubmit={save}>
          <div class="field">
            <label for={`end-${which}`}>{label}</label>
            <input
              type="text"
              id={`end-${which}`}
              name="place"
              maxLength={120}
              defaultValue={place?.name ?? ''}
              placeholder={start ? T.startPlaceHint : T.endPlaceHint}
              autoFocus
            />
          </div>
          <div class="trip-end-row">
            <div class="field">
              <label for={`end-${which}-mode`}>{T.journeyMode}</label>
              <select id={`end-${which}-mode`} name="mode" defaultValue={mode ?? ''}>
                <option value="">—</option>
                {JOURNEY_MODES.map(each => (
                  <option key={each} value={each}>
                    {T.modes?.[each] ?? each}
                  </option>
                ))}
              </select>
            </div>
            <div class="field">
              <label for={`end-${which}-time`}>{T.setOffTime}</label>
              <input type="time" id={`end-${which}-time`} name="time" defaultValue={time ?? ''} />
            </div>
          </div>
          <div class="trip-end-actions">
            <Button type="submit" class="pill-btn primary" busy={busy}>
              {T.endsSave}
            </Button>
            <button type="button" class="link-btn" data-action="end-cancel" onClick={() => setEditing(false)}>
              {T.close}
            </button>
          </div>
        </form>
      ) : (
        <div class="trip-end-line">
          <span class="trip-end-text">
            <b>
              {place ? fill(start ? T.startAt : T.endAt, { place: place.name }) : start ? T.startAsk : T.endAsk}
              {fromPassport ? <span class="muted trip-end-passport"> {T.fromPassport}</span> : null}
            </b>
            {how ? (
              <span class="muted" data-end-how="">
                {how}
              </span>
            ) : null}
            {route && stage && (
              <RouteLink
                href={route}
                text={fill(start ? T.routeTo : T.routeFrom, { place: stage.place.name })}
                data-end-route=""
              />
            )}
          </span>
          <button
            type="button"
            class="trip-end-btn"
            data-action={`end-${which}`}
            aria-label={label}
            title={label}
            onClick={() => setEditing(true)}
          >
            <IconSvg path={place ? PENCIL : PLUS} />
          </button>
        </div>
      )}
    </li>
  );
}

/**
 * The trip's stages, as a thread: how ready the trip is, each stage with where it sleeps and what is done there, the whole
 * trip's route (ADR 191), and a stage to add at the end — said at once when the trip has none.
 */
export function TripRouteTab({ trip }: { trip: Trip }) {
  const T = words();
  const me = useTrip(state => state.me);
  const home = useTrip(state => state.home ?? null);
  const journey = trip.stages.length > 1 ? journeyOf(trip, endsOf(trip, me, home)) : null;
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
        <JourneyEnd trip={trip} which="start" />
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
        <JourneyEnd trip={trip} which="end" />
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
