import { useEffect, useRef } from 'preact/hooks';

import type { Stamp } from '@web/stores/passport';

type Inked = { svg: SVGElement; kind: string; ink: string; tilt: number };

declare global {
  interface Window {
    AkosteInkStamp?: {
      inkStamp(o: Record<string, unknown>): Inked;
      welcomeStamp(o: Record<string, unknown>): Inked;
    };
  }
}

/** The words a list of stamps says: its name, the welcome stamp's word, and each appreciation a host may give. */
export interface StampWords {
  /** The list's name, read by a screen reader. */
  label: string;
  welcome: string;
  appreciations: Record<string, string>;
}

/** A month in full (« avril 2026 »), or short on a stamp (« avr. 2026 »), where room is scarce. */
export function month(ym: string | null | undefined, locale: string, length: 'long' | 'short' = 'long'): string {
  if (!ym) return '';
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString(locale, {
    month: length,
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** A day as a real stamp dates it (« 14 mars 2025 », « Dec 11, 2026 »): the welcome stamp's, where no other way of writing it is given. */
export function stampDay(ymd: string, locale: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(y, m - 1, d)),
  );
}

const country = (code: string | undefined, locale: string): string => {
  try {
    return code ? (new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code) : '';
  } catch {
    return code || '';
  }
};

/** One stamp: its shape, ink and tilt from the ink, its drawing (an SVG built node by node by ink-stamp.js) put in its place. */
function StampItem({ inked, order }: { inked: Inked; order: number }) {
  const li = useRef<HTMLLIElement>(null);
  useEffect(() => {
    li.current?.replaceChildren(inked.svg);
  }, [inked]);
  return (
    <li
      ref={li}
      class={`stamp ink-${inked.ink}`}
      data-shape={inked.kind}
      style={{ '--stamp-tilt': `${inked.tilt}deg`, '--stamp-order': String(order) }}
    />
  );
}

/**
 * The stamps, inked by web/static/ink-stamp.js (ADR 146, `window.AkosteInkStamp`): each one's shape, ink and tilt come from its stay; the
 * host's appreciation on its band, the month in small where the shape has room. The welcome stamp (ADR 145), dated the day it was
 * stamped (`day`, as the page or the view writes a date), comes last, as the oldest: every host sees it. The same list on the site's
 * passport (its card, its carnet) and in the assistant's views of a passport (ADR 232): what it says is given, in the words of
 * whoever draws it.
 */
export function StampList({
  stamps,
  withCountry,
  welcome,
  accountId,
  words,
  locale,
  day,
}: {
  stamps: Stamp[];
  withCountry: boolean;
  welcome?: { on: string } | null;
  accountId: string;
  words: StampWords;
  locale: string;
  day: (iso: string) => string;
}) {
  const ink = window.AkosteInkStamp;
  if (!ink) return null;
  const items = [...stamps.map(stamp => ({ stamp })), ...(welcome ? [{ welcome }] : [])] as (
    { stamp: Stamp } | { welcome: { on: string } }
  )[];
  return (
    <ul class={withCountry ? 'stamps' : 'stamps small'} aria-label={words.label}>
      {items.map((item, order) => {
        const inked =
          'welcome' in item
            ? ink.welcomeStamp({ key: accountId, words: words.welcome, day: day(item.welcome.on), locale })
            : ink.inkStamp({
                key: item.stamp.bookingId,
                city: item.stamp.city,
                country: withCountry ? country(item.stamp.country, locale) : '',
                month: month(item.stamp.month, locale, 'short'),
                appreciation: item.stamp.appreciation,
                words: (item.stamp.appreciation && words.appreciations[item.stamp.appreciation]) || null,
                locale,
              });
        return <StampItem key={'welcome' in item ? 'welcome' : item.stamp.bookingId} inked={inked} order={order} />;
      })}
    </ul>
  );
}
