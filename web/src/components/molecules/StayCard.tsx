import type { ComponentChildren } from 'preact';

/**
 * A stay, a booking or a place as a card of a list (`li`, its class the list's: `booking`, `card`, `card next`): what names it,
 * where it is, the stay in words, then what the list adds (its price and badges, a note, the gestures). What it is about is its
 * `data-*` (`data-booking`, `data-listing`, `data-elsewhere`); every text is given, in the reader's words.
 */
export function StayCard({
  class: className,
  title,
  place,
  stay,
  children,
  ...data
}: {
  class: string;
  title: string;
  place?: string | null;
  stay?: string | null;
  children?: ComponentChildren;
  [attribute: `data-${string}`]: string | undefined;
}) {
  return (
    <li class={className} {...data}>
      <h3>{title}</h3>
      {place ? <p class="muted">{place}</p> : null}
      {stay ? <p class="muted">{stay}</p> : null}
      {children}
    </li>
  );
}
