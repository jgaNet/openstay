import { useState } from 'preact/hooks';

import { Button } from '@web/components/atoms/Button';
import { shortDay } from '@web/lib/agenda';
import { words } from '@web/lib/akoste';
import { dayFor, keptAs, type Stage, type Trip } from '@web/lib/travellerToday';
import { todayWords } from '@web/lib/travellerTodayWords';
import { useTravellerToday, type Thing } from '@web/stores/travellerToday';

/** What a thing found says under its name: its kind, how far it is from the stage, its hours on the day it would be kept. */
export function thingMeta(thing: Thing, day: string): string {
  const W = todayWords();
  const open = thing.openDays?.find(d => d.day === day);
  const hours = open ? W.hours(open.opens, open.closes) : W.hours(thing.time ?? null, thing.endTime ?? null);
  return [
    W.kinds[thing.kind ?? ''] ?? null,
    typeof thing.distanceKm === 'number' ? W.km(thing.distanceKm) : null,
    hours,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * A thing to do found around a stage, as a card of a list that scrolls sideways (`card`) or a line of the search's results
 * (`row`): its name, what it is, and the one gesture that adds it to the trip on its day (« + sam. 27 »), or the day it already is
 * in the trip on (« Dans le voyage · dim. 28 »).
 */
export function TodayThing({
  thing,
  stage,
  trip,
  today,
  variant,
}: {
  thing: Thing;
  stage: Stage;
  trip: Trip;
  today: string;
  variant: 'card' | 'row';
}) {
  const W = todayWords();
  const locale = words().locale;
  const [busy, setBusy] = useState(false);
  const day = dayFor(thing, stage, today);
  const kept = keptAs(trip, thing.title);
  const add = async () => {
    setBusy(true);
    try {
      await useTravellerToday.getState().add(thing, stage);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li class={`tt-thing ${variant}`} data-thing={thing.id} data-pack={thing.pack}>
      <span class="tt-thing-text">
        <strong>{thing.title}</strong>
        <span class="muted">{thingMeta(thing, day)}</span>
      </span>
      {kept ? (
        <span class="tt-kept" data-kept={kept.day}>
          {W.kept(shortDay(kept.day, locale))}
        </span>
      ) : (
        <Button class="pill-btn primary tt-add" busy={busy} data-day={day} onClick={() => void add()}>
          {variant === 'card' ? W.addToTrip : W.addOn(shortDay(day, locale))}
          <span class="sr-only">{` · ${W.addOf(thing.title, shortDay(day, locale))}`}</span>
        </Button>
      )}
    </li>
  );
}
