import type { ComponentChildren } from 'preact';

import { agendaKindOf, type AgendaItem } from '@web/lib/agenda';

/**
 * A thing of the calendar as the assistant's view of it draws it (`.item`, the view's own stylesheet): when, what, its kind,
 * booked or only planned, whether it overlaps another, the trip it belongs to, its place, and the gestures given (`children`,
 * beside its link). The calendar page draws the same thing with its own markup and its gestures on the API (AgendaItemRow);
 * this one says only what it is given, the words included.
 */
export function AgendaItemCard({
  item,
  when,
  kindLabel,
  bookedLabel,
  overlapsLabel,
  tripLabel,
  link,
  children,
}: {
  item: AgendaItem;
  when: string;
  kindLabel: string;
  bookedLabel: string;
  overlapsLabel: string;
  tripLabel: string;
  /** A link that may be followed (http(s) only), and its words. */
  link: { url: string; label: string } | null;
  children?: ComponentChildren;
}) {
  const overlap = !!(item.overlaps && item.overlaps.length > 0);
  return (
    <li
      class={`item k-${agendaKindOf(item)}${item.booked ? '' : ' planned'}${overlap ? ' overlap' : ''}`}
      data-item={item.id}
      data-origin={item.origin}
    >
      <div class="body">
        <p class="line">
          <span class="time">{when}</span>
          <strong>{item.title}</strong>
        </p>
        <p class="tags">
          <span class="tag">{kindLabel}</span>
          <span class={`tag${item.booked ? ' booked' : ''}`} data-booked={item.booked ? 'yes' : 'no'}>
            {bookedLabel}
          </span>
          {overlap ? (
            <span class="tag overlap" data-overlap="">
              {overlapsLabel}
            </span>
          ) : null}
          <span class="tag trip">{tripLabel}</span>
        </p>
        {item.place && item.place.name && item.origin !== 'stage' ? <p class="muted">{item.place.name}</p> : null}
        <div class="acts">
          {link ? (
            <a href={link.url} target="_blank" rel="noopener noreferrer">
              {link.label}
            </a>
          ) : null}
          {children}
        </div>
      </div>
    </li>
  );
}
