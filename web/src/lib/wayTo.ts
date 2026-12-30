// The way to a step of a visit's guide: a route on a map from where the person is, on foot when the step is near.

export interface Point {
  lat: number;
  lng: number;
}

/** Where a route is asked, as the answer gives it: `{to}` is the destination, `onFoot` what says it is walked. */
export interface Routes {
  url: string;
  onFoot: string;
}

/** How far a step may be for its route to be asked on foot, in kilometres as the crow flies. */
export const WALKABLE_KM = 2;

/** How far apart two points are, in kilometres, as the crow flies. */
export const kmBetween = (a: Point, b: Point): number => {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
};

/**
 * The route to a step, at the address the answer gives, from where the person is: the map finds them itself, so the address carries
 * no origin and their position never leaves the view. On foot when they are near the step: by their position when the
 * device gives it, else when they are on the visit already (`onSite`: the walk is started); farther, or not known, the map chooses.
 */
export const wayTo = (routes: Routes, to: Point | string, from: Point | null, onSite: boolean): string => {
  const destination = typeof to === 'string' ? to : `${to.lat},${to.lng}`;
  const near = from && typeof to !== 'string' ? kmBetween(from, to) <= WALKABLE_KM : onSite;
  return `${routes.url.replace('{to}', encodeURIComponent(destination))}${near ? routes.onFoot : ''}`;
};
