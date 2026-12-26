import { useEffect } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { RouteLink } from '@web/components/atoms/RouteLink';
import { TripStageItem } from '@web/components/organisms/TripStageItem';
import { useBusy } from '@web/hooks/useBusy';
import { words } from '@web/lib/akoste';
import { locate } from '@web/lib/akosteMap';
import { nextStageDates, through, type Trip } from '@web/lib/trip';
import { useAlert } from '@web/stores/alert';
import { useTrip } from '@web/stores/trip';

/**
 * A stage added: a place, found on the map by its name when it can be, and its nights within the trip's dates — the first nights
 * no stage covers yet, until the next stage. A trip just made asks for its first stage at once.
 */
function AddStageForm({ trip }: { trip: Trip }) {
  const T = words();
  const [busy, run] = useBusy();
  const next = nextStageDates(trip);
  useEffect(() => {
    if (useTrip.getState().fresh !== trip.id) return;
    useTrip.setState({ fresh: null });
    if (!trip.stages.length) document.getElementById('stage-place')?.focus();
  }, [trip.id]);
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
      if (await command!(`/trips/${encodeURIComponent(trip.id)}/stages`, { body, auth })) await reread(T.stageAdded);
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

/** The stages, in order: the whole trip's route (ADR 191), each stage, and a stage to add. */
export function TripStages({ trip }: { trip: Trip }) {
  const T = words();
  const journey = trip.stages.length > 1 ? through(trip.stages.map(stage => stage.place)) : null;
  return (
    <section class="trip-section" aria-labelledby="stages-title">
      <h2 id="stages-title">{T.stages}</h2>{' '}
      {journey && (
        <p class="trip-journey">
          <RouteLink
            href={journey}
            text={T.journeyRoute.replace('{n}', String(trip.stages.length))}
            data-journey-route=""
          />
        </p>
      )}{' '}
      {trip.stages.length ? (
        <ul class="trip-stages">
          {trip.stages.map((stage, i) => (
            <TripStageItem key={stage.id} trip={trip} stage={stage} index={i} />
          ))}
        </ul>
      ) : (
        <p class="muted" data-no-stages>
          {T.noStages}
        </p>
      )}{' '}
      <AddStageForm trip={trip} />
    </section>
  );
}
