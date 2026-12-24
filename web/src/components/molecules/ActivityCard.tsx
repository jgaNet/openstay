import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';

import { IconSvg } from '@web/components/atoms/IconSvg';
import { httpLink } from '@web/lib/agenda';
import { KIND_ICONS } from '@web/lib/trip';

/** A thing to do found around a place (show_activity_search, GET /activities): an outing, or a place to visit. */
export type Activity = {
  id: string;
  pack: 'events' | 'sights';
  title: string;
  kind?: string;
  day: string;
  time?: string | null;
  summary?: string | null;
  url?: string | null;
  imageUrl?: string | null;
  imageCredit?: { author?: string | null; licence?: string | null; page?: string | null } | null;
  publisher?: string | null;
  distanceKm?: number | null;
  hoursKnown?: boolean;
  place?: { name?: string; lat?: number; lng?: number } | null;
  openDays?: { day: string; opens: string | null; closes: string | null }[];
};

/**
 * A thing to do as the assistant's view draws it (`.act`, the view's own stylesheet): its picture or its kind's icon, what it is,
 * when and how far; its details when unfolded (`details`, the words given); that it is added, when it is (`done`); and the
 * gestures given (`children`). The calendar page's finder draws a thing found with its own markup (AgendaFinder's ActivityItem);
 * this one says only what it is given.
 */
export function ActivityCard({
  item,
  kind,
  kindLabel,
  when,
  away,
  details,
  done,
  children,
}: {
  item: Activity;
  /** The kind it is drawn in: one of KIND_ICONS. */
  kind: string;
  kindLabel: string;
  when: string;
  away: string | null;
  details: {
    hoursUnknown: string;
    openLink: string;
    publisher: (name: string) => string;
    photo: (credit: string) => string;
  } | null;
  done: string | null;
  children: ComponentChildren;
}) {
  // A picture the frame may not load (its host outside the view's policy, a dead address) gives way to the kind's icon, never to a
  // broken image.
  const [failed, setFailed] = useState<string | null>(null);
  const link = httpLink(item.imageUrl);
  const image = link && link !== failed ? link : null;
  const url = httpLink(item.url);
  const credit = item.imageCredit && httpLink(item.imageCredit.page) ? item.imageCredit : null;
  return (
    <li class={`act k-${kind}${done ? ' added' : ''}`} data-activity={item.id}>
      <div class="pic" aria-hidden="true">
        {image ? (
          <img src={image} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setFailed(image)} />
        ) : (
          <IconSvg path={KIND_ICONS[kind]} />
        )}
      </div>
      <div class="info">
        <h2>{item.title}</h2>
        <p class="meta">
          <span class="kind">{kindLabel}</span>
          <span>{when}</span>
          {away ? <span>{away}</span> : null}
        </p>
        {details ? (
          <div class="details" data-details="">
            {item.place && item.place.name ? <p>{item.place.name}</p> : null}
            {item.summary ? <p>{item.summary}</p> : null}
            {item.hoursKnown === false ? <p class="muted">{details.hoursUnknown}</p> : null}
            {url ? (
              <p>
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {details.openLink}
                </a>
              </p>
            ) : null}
            {item.publisher || credit ? (
              <p class="foot">
                {item.publisher ? <span>{details.publisher(item.publisher)}</span> : null}
                {credit ? (
                  <a href={httpLink(credit.page) as string} target="_blank" rel="noopener noreferrer">
                    {` ${details.photo([credit.author, credit.licence].filter(Boolean).join(', '))}`}
                  </a>
                ) : null}
              </p>
            ) : null}
          </div>
        ) : null}
        {done ? (
          <p class="done" data-added="">
            {done}
          </p>
        ) : null}
        <div class="buttons">{children}</div>
      </div>
    </li>
  );
}
