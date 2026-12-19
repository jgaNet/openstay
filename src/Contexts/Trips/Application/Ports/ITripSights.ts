import { IResult } from '@Architecture/Domain';

import { OpeningHours } from '@Contexts/Trips/Domain/Trip/LocalEvents';

/**
 * A place to visit near a stage, as a source of tourism data says it (ADR 189): a site to see or a place to eat, its title and
 * summary in the language asked, its classes (such as Museum or Restaurant), where it is, its opening hours (none when they are not
 * known), an image and a page, and who published it.
 */
export interface TripSight {
  id: string;
  title: string;
  summary: string | null;
  classes: string[];
  place: { name: string; lat: number; lng: number };
  hours: OpeningHours[];
  imageUrl: string | null;
  url: string | null;
  publisher: string | null;
}

/** Which places are asked for: the sites to see, or the places to eat. */
export type SightsWanted = 'sites' | 'food';

/**
 * The places to visit around a trip's stage (ADR 189): an outside system, asked for a point, a distance and the kind of places.
 * Trips owns the question; an adapter over a source of tourism data answers it. A server that has none refuses
 * TourismNotConfigured, a source that fails TourismUnavailable.
 */
export interface ITripSights {
  sightsAround(
    point: { lat: number; lng: number },
    km: number,
    wanted: SightsWanted,
    lang: string,
  ): Promise<IResult<TripSight[]>>;
}
