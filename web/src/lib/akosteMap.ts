/**
 * The site's maps (web/static/map.js, `window.AkosteMap`), loaded by the document as a classic script and used by the React pages from
 * an effect on a ref: Leaflet is its business, loaded only when a map is drawn. Absent (a page that does not load it), nothing.
 */
export type MapPoint = { latitude: number; longitude: number };
export type ItineraryPoint = MapPoint & { n: number | null; label: string; kind: string };

export interface AkosteMapApi {
  locate(query: string): Promise<MapPoint | null>;
  itinerary(el: HTMLElement, points: ItineraryPoint[]): Promise<void>;
  picker(el: HTMLElement, at: Partial<MapPoint> & { query?: string }, onPick: (point: MapPoint) => void): Promise<void>;
  [name: string]: unknown;
}

export const akosteMap = (): AkosteMapApi | undefined => (window as unknown as { AkosteMap?: AkosteMapApi }).AkosteMap;

/** A place's point, found by its name (Nominatim, through map.js); null when the map is not there or finds none. */
export const locate = (name: string): Promise<MapPoint | null> => akosteMap()?.locate(name) ?? Promise.resolve(null);
