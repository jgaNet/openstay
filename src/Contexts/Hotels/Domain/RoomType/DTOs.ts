/** A room type as it is kept, with the version it was read at. */
export interface RoomTypeSnapshot {
  id: string;
  version: number;
  establishmentId: string;
  /** The establishment's organisation and the owner its unit listings are hosted by, kept from the establishment. */
  organisationId: string;
  hostId: string;
  name: string;
  description: string;
  capacity: number;
  /** The language its name and description are written in, a tag (`fr`); null when none was given. */
  language: string | null;
  /** The nightly price of any of its units, in the minor unit of `currency`. */
  nightlyPrice: number;
  /** The establishment's place and currency, kept from it: every unit is a listing there, in that currency. */
  city: string;
  country: string;
  currency: string;
  /** The listing ids of its units, in the order they were added or attached. */
  unitIds: string[];
  /** Its name and description in the languages other than its own, in the order they were first written (ADR 126). */
  translations: { language: string; name: string; description: string }[];
  addedAt: string;
  /**
   * The nights the channel manager closed, by unit (ADR 149): each unit's nights, YYYY-MM-DD, in date order; empty for a unit it closed
   * none of, and absent from a type kept before it.
   */
  channelClosed?: Record<string, string[]>;
}
