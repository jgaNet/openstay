import { useRef } from 'preact/hooks';

import { shortDay } from '@web/lib/agenda';

type Span = {
  from: string;
  to: string;
  stages: { checkIn: string; checkOut: string }[];
  visits: { day: string | null }[];
};

/** The days the trip's stages and visits take, which its dates must keep: null when it has neither. */
export function heldDays(trip: Span): { from: string; to: string } | null {
  const days = [
    ...trip.stages.flatMap(stage => [stage.checkIn, stage.checkOut]),
    ...trip.visits.flatMap(visit => (visit.day ? [visit.day] : [])),
  ].sort();
  return days.length ? { from: days[0], to: days[days.length - 1] } : null;
}

/**
 * One of a trip's dates, touched to choose another in the browser's own calendar: chosen, it is sent at once. Its field stays the
 * browser's (data-figures: a French page writes no figures over it), bound to the days the trip must keep.
 */
function DatePick(props: {
  end: 'from' | 'to';
  day: string;
  min?: string;
  max?: string;
  label: string;
  locale: string;
  onPick: (day: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const open = () => {
    const input = field.current;
    if (!input) return;
    input.value = props.day;
    try {
      input.showPicker();
    } catch {
      input.focus();
      input.click();
    }
  };
  return (
    <span class="trip-date-pick">
      <button type="button" class="trip-date" data-action={`pick-${props.end}`} title={props.label} onClick={open}>
        {shortDay(props.day, props.locale, false)}
        <span class="sr-only"> · {props.label}</span>
      </button>
      <input
        ref={field}
        type="date"
        class="trip-date-field"
        data-figures="picker"
        data-date={props.end}
        tabIndex={-1}
        aria-hidden="true"
        defaultValue={props.day}
        min={props.min}
        max={props.max}
        onInput={e => {
          const day = (e.currentTarget as HTMLInputElement).value;
          if (day && day !== props.day) props.onPick(day);
        }}
      />
    </span>
  );
}

/**
 * A trip's dates, « 5 juil. → 9 juil. », each touched to make the trip start or end earlier or later: the start no later than its
 * first stage or visit, the end no earlier than its last; whatever the trip still refuses is the caller's to say.
 */
export function TripDatePicks(props: {
  trip: Span;
  locale: string;
  labels: { from: string; to: string };
  onPick: (change: { from?: string; to?: string }) => void;
}) {
  const { trip, locale, labels, onPick } = props;
  const held = heldDays(trip);
  return (
    <span class="trip-dates">
      <DatePick
        end="from"
        day={trip.from}
        max={held?.from ?? trip.to}
        label={labels.from}
        locale={locale}
        onPick={from => onPick({ from })}
      />
      <span aria-hidden="true"> → </span>
      <DatePick
        end="to"
        day={trip.to}
        min={held?.to ?? trip.from}
        label={labels.to}
        locale={locale}
        onPick={to => onPick({ to })}
      />
    </span>
  );
}
