import { IResult } from '@Architecture/Domain';

/**
 * An event near a place, as a source of events says it (ADR 189): its title and summary in the language asked, what it is (the
 * source's classes, such as Concert or Market), its days and hours, where it takes place, an image and a page, and who published it.
 * Days are YYYY-MM-DD, hours HH:MM, local to the place.
 */
export interface TripEvent {
  id: string;
  title: string;
  summary: string | null;
  classes: string[];
  firstDay: string;
  lastDay: string;
  startTime: string | null;
  endTime: string | null;
  place: { name: string; lat: number; lng: number };
  imageUrl: string | null;
  url: string | null;
  publisher: string | null;
}

/**
 * The events around a trip's stage (ADR 189): an outside system, asked for a point, a distance and the days of the stay. Trips owns
 * the question; an adapter over a source of events answers it. A server that has none refuses TourismNotConfigured, a source that
 * fails TourismUnavailable.
 */
export interface ITripEvents {
  eventsAround(
    point: { lat: number; lng: number },
    km: number,
    days: { from: string; to: string },
    lang: string,
  ): Promise<IResult<TripEvent[]>>;
}
