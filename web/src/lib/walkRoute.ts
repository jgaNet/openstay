/**
 * The way to the next place, asked of OpenStreetMap's routing service on foot (ADR 247): the FOSSGIS one, which OpenStreetMap's own
 * directions use. What the page shows of it is decided in walk.ts.
 */

import { routeOf, type Point, type WalkRoute } from '@web/lib/walk';

const ROUTING = 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';

/** The way on foot from `from` to `to`; null when the service does not answer one. */
export async function routeOnFoot(from: Point, to: Point): Promise<WalkRoute | null> {
  const answer = await fetch(
    `${ROUTING}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`,
  ).catch(() => null);
  if (!answer?.ok) return null;
  return routeOf(await answer.json().catch(() => null), from);
}
