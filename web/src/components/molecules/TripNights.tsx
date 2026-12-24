import { asDate, colourOf, nextDay } from '@web/lib/tripView';

/**
 * Every night of a trip, as a calendar, Monday first, each night the colour of its stage (`.s0` … `.s7`), its stage's name and
 * how many visits it holds. `long` writes a day in full, for the night's title; `visitsOn` says a day's visits, or nothing.
 */
export function TripNights({
  stages,
  weekdays,
  label,
  long,
  visitsOn,
}: {
  stages: { label: string; checkIn: string; checkOut: string }[];
  weekdays: string[];
  label: string;
  long: (day: string) => string;
  visitsOn: (day: string) => string | null;
}) {
  const nights: { day: string; index: number; label: string }[] = [];
  stages.forEach((stage, index) => {
    for (let day = stage.checkIn; day < stage.checkOut; day = nextDay(day))
      nights.push({ day, index, label: stage.label });
  });
  const offset = nights.length ? (asDate(nights[0].day).getUTCDay() + 6) % 7 : 0;
  return (
    <div class="calendar" role="group" aria-label={label}>
      {weekdays.map(name => (
        <div class="weekday">{name}</div>
      ))}
      {Array.from({ length: offset }, () => (
        <div />
      ))}
      {nights.map(night => {
        const visits = visitsOn(night.day);
        return (
          <div class={`night ${colourOf(night.index)}`} title={`${long(night.day)} · ${night.label}`}>
            {String(asDate(night.day).getUTCDate())}
            <small>{night.label}</small>
            {visits ? <small>{visits}</small> : null}
          </div>
        );
      })}
    </div>
  );
}
