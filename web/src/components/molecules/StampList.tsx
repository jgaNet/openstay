import { useEffect, useRef } from 'preact/hooks';

import { S, words } from '@web/lib/akoste';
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
 * The stamps, inked by site/ink-stamp.js (ADR 146, `window.AkosteInkStamp`): each one's shape, ink and tilt come from its stay; the
 * host's appreciation on its band, the month in small where the shape has room. The welcome stamp (ADR 145), dated the day it was
 * stamped, comes last, as the oldest: every host sees it.
 */
export function StampList({
  stamps,
  withCountry,
  welcome,
  accountId,
}: {
  stamps: Stamp[];
  withCountry: boolean;
  welcome?: { on: string } | null;
  accountId: string;
}) {
  const T = words();
  const ink = window.AkosteInkStamp;
  if (!ink) return null;
  const items = [...stamps.map(stamp => ({ stamp })), ...(welcome ? [{ welcome }] : [])] as (
    { stamp: Stamp } | { welcome: { on: string } }
  )[];
  const figures = S().figures as (iso: string, locale: string) => string;
  return (
    <ul class={withCountry ? 'stamps' : 'stamps small'} aria-label={T.stampsTitle}>
      {items.map((item, order) => {
        const inked =
          'welcome' in item
            ? ink.welcomeStamp({
                key: accountId,
                words: T.welcome,
                day: figures(item.welcome.on, T.locale),
                locale: T.locale,
              })
            : ink.inkStamp({
                key: item.stamp.bookingId,
                city: item.stamp.city,
                country: withCountry ? country(item.stamp.country, T.locale) : '',
                month: month(item.stamp.month, T.locale, 'short'),
                appreciation: item.stamp.appreciation,
                words: (item.stamp.appreciation && T.appreciations[item.stamp.appreciation]) || null,
                locale: T.locale,
              });
        return <StampItem key={'welcome' in item ? 'welcome' : item.stamp.bookingId} inked={inked} order={order} />;
      })}
    </ul>
  );
}
