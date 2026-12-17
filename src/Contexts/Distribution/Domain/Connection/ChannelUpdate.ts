/**
 * What the channel manager sent, once read in Distribution's words (ADR 151): the property it is about, by the hotel code Akoste gave
 * its connection (ADR 162), the request's own id (the same update sent twice has the same), when the channel manager says it sent it (null when its
 * format does not say), and each change it carries. Each change is about the channel manager's room type, by its id there, and, for
 * a rate or a restriction, about one of its rates; its nights run from `from` up to the night before `to` (YYYY-MM-DD).
 */
export interface ChannelUpdate {
  requestId: string;
  hotelCode: string;
  sentAt: string | null;
  changes: ChannelChange[];
}

/** How many rooms of the type are free on each night. */
export interface AvailabilityChange {
  kind: 'availability';
  channelRoomTypeId: string;
  from: string;
  to: string;
  rooms: number;
}

/** The price of each night for the rate, in the minor unit of `currency`. */
export interface RateChange {
  kind: 'rates';
  channelRoomTypeId: string;
  channelRateId: string;
  from: string;
  to: string;
  price: number;
  currency: string;
}

/** What the rate allows on each night; null when the channel manager did not speak of it. */
export interface RestrictionChange {
  kind: 'restrictions';
  channelRoomTypeId: string;
  channelRateId: string;
  from: string;
  to: string;
  minNightsFromArrival: number | null;
  closedToArrival: boolean | null;
  closedToDeparture: boolean | null;
}

export type ChannelChange = AvailabilityChange | RateChange | RestrictionChange;
