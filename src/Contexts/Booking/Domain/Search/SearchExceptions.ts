import { Exception } from '@Architecture/Domain';

/** The refusals of a search: one class per rule, so that a client can act on each differently. */
export class SearchNeedsCity extends Exception {
  constructor(city: unknown) {
    super({ service: 'Booking', type: 'SearchNeedsCity', message: 'A search names a city', context: { city } });
  }
}

/** A region is one of France's regions or départements, by its ISO 3166-2 code: any other is refused. */
export class UnknownRegion extends Exception {
  constructor(region: unknown) {
    super({
      service: 'Booking',
      type: 'UnknownRegion',
      message:
        'A region is named by its ISO 3166-2 code, one of the regions or départements of France (FR-BRE, FR-29, FR-2A, FR-971…)',
      context: { region },
    });
  }
}

/** A search names a city, an area of the map or a region: one that names none of them is refused. */
export class SearchNeedsCityOrArea extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'SearchNeedsCityOrArea',
      message: 'A search names a city, an area of the map or a region, or several of them',
      context: {},
    });
  }
}

/** An area has all four edges or none: a box with some of them and not all is refused. */
export class AreaEdgesPartial extends Exception {
  constructor(edges: unknown) {
    super({
      service: 'Booking',
      type: 'AreaEdgesPartial',
      message: 'An area has all four edges, south, west, north and east, or none',
      context: { edges },
    });
  }
}

/** An edge of an area is a number of degrees: a latitude from -90 to 90, or a longitude from -180 to 180. */
export class InvalidCoordinate extends Exception {
  constructor(edge: 'south' | 'west' | 'north' | 'east', value: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidCoordinate',
      message: 'An edge of an area is a number of degrees: a latitude from -90 to 90, a longitude from -180 to 180',
      context: { [edge]: value },
    });
  }
}

/** The south of an area is not above its north. */
export class SouthAboveNorth extends Exception {
  constructor(south: number, north: number) {
    super({
      service: 'Booking',
      type: 'SouthAboveNorth',
      message: 'The south of an area is not above its north',
      context: { south, north },
    });
  }
}

/** The west of an area is not east of its east. */
export class WestEastOfEast extends Exception {
  constructor(west: number, east: number) {
    super({
      service: 'Booking',
      type: 'WestEastOfEast',
      message: 'The west of an area is not east of its east',
      context: { west, east },
    });
  }
}

export class DatesNotPaired extends Exception {
  constructor(checkIn: unknown, checkOut: unknown) {
    super({
      service: 'Booking',
      type: 'DatesNotPaired',
      message: 'A stay has both a check-in and a check-out, or neither',
      context: { checkIn, checkOut },
    });
  }
}

export class InvalidDate extends Exception {
  constructor(date: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidDate',
      message: 'A date is a day of the calendar, written YYYY-MM-DD',
      context: { date },
    });
  }
}

export class NoNight extends Exception {
  constructor(checkIn: unknown, checkOut: unknown) {
    super({
      service: 'Booking',
      type: 'NoNight',
      message: 'The check-out is after the check-in: a stay has at least one night',
      context: { checkIn, checkOut },
    });
  }
}

export class InvalidGuests extends Exception {
  constructor(guests: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidGuests',
      message: 'The number of guests is a whole number, 1 or more',
      context: { guests },
    });
  }
}

export class InvalidMaxPrice extends Exception {
  constructor(maxPrice: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidMaxPrice',
      message: 'The highest nightly price is a whole number of cents, 0 or more',
      context: { maxPrice },
    });
  }
}

export class UnknownFilterAmenity extends Exception {
  constructor(amenity: unknown) {
    super({
      service: 'Booking',
      type: 'UnknownFilterAmenity',
      message: 'A search names amenities from the list of amenities, separated by commas',
      context: { amenity },
    });
  }
}

export class UnknownFilterSetting extends Exception {
  constructor(setting: unknown) {
    super({
      service: 'Booking',
      type: 'UnknownFilterSetting',
      message: 'A search names settings from the list of settings, separated by commas',
      context: { setting },
    });
  }
}

export class InvalidPets extends Exception {
  constructor(pets: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidPets',
      message: 'The pets filter is true or false',
      context: { pets },
    });
  }
}

/** The free filter is `true` or `false`: any other value is refused (the free-hosting storm). */
export class InvalidFreeFilter extends Exception {
  constructor(free: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidFreeFilter',
      message: 'The free filter is true or false',
      context: { free },
    });
  }
}

/** A search is sorted by `default` (or not sorted) or by `rating`: any other order is refused. */
/** A search keeps the example listings out, or asks for them only (`example=only`): any other value is refused. */
export class UnknownExampleFilter extends Exception {
  constructor(example: unknown) {
    super({
      service: 'Booking',
      type: 'UnknownExampleFilter',
      message: 'A search asks for the example listings only with example=only, or leaves them out',
      context: { example },
    });
  }
}

export class UnknownSort extends Exception {
  constructor(sort: unknown) {
    super({
      service: 'Booking',
      type: 'UnknownSort',
      message: 'A search is sorted by default, by rating, by price or by distance',
      context: { sort },
    });
  }
}

/** The venues filter is `true` or `false`: any other value is refused (the event-venues storm). */
export class InvalidVenuesFilter extends Exception {
  constructor(venues: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidVenuesFilter',
      message: 'The venues filter is true or false',
      context: { venues },
    });
  }
}

/** The event type filter names one event, in lower case words joined by hyphens (the event-venues storm). */
export class InvalidEventTypeFilter extends Exception {
  constructor(eventType: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidEventTypeFilter',
      message: 'The event type filter names one event, as GET /event-types lists them',
      context: { eventType },
    });
  }
}

/** The instant-booking filter is `true` or `false`: anything else is refused. */
export class InvalidInstantFilter extends Exception {
  constructor(instant: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidInstantFilter',
      message: 'The instant filter is true or false',
      context: { instant },
    });
  }
}

/** The cancellation filter names the strictest policy kept, `flexible` or `moderate`: anything else is refused. */
export class UnknownCancellationFilter extends Exception {
  constructor(cancellation: unknown) {
    super({
      service: 'Booking',
      type: 'UnknownCancellationFilter',
      message: 'The cancellation filter is flexible or moderate: the strictest cancellation policy kept',
      context: { cancellation },
    });
  }
}

/** The verified filter is `true` or `false`: anything else is refused. */
export class InvalidVerifiedFilter extends Exception {
  constructor(verified: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidVerifiedFilter',
      message: 'The verified filter is true or false',
      context: { verified },
    });
  }
}

/** The lowest rating is a number from 1 to 5: anything else is refused. */
export class InvalidMinRating extends Exception {
  constructor(minRating: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidMinRating',
      message: 'The lowest rating is a number from 1 to 5',
      context: { minRating },
    });
  }
}

/** The deals filter is `true` or `false`: anything else is refused. */
export class InvalidDealsFilter extends Exception {
  constructor(deals: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidDealsFilter',
      message: 'The deals filter is true or false',
      context: { deals },
    });
  }
}

/** A deal is a discount on a stay: a search for deals gives the stay's dates. */
export class DealsNeedDates extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'DealsNeedDates',
      message: 'A search for deals gives the dates of the stay: a deal is a discount on its price',
      context: {},
    });
  }
}

/** A search sorted by distance measures from the centre of an area: a search by city alone has no such point. */
export class DistanceNeedsAnArea extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'DistanceNeedsAnArea',
      message: 'A search sorted by distance names an area of the map: the distance is measured from its centre',
      context: {},
    });
  }
}

/** A language is named by its ISO 639-1 code, two letters (`en`, `fr`): anything else is refused. */
export class InvalidWrittenIn extends Exception {
  constructor(writtenIn: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidWrittenIn',
      message: 'A language is named by its ISO 639-1 code, two letters (en, fr, de…)',
      context: { writtenIn },
    });
  }
}

/** A journey is given whole: its point and its minutes, both; the mode alone, or one of the two, is refused. */
export class TravelPartial extends Exception {
  constructor() {
    super({
      service: 'Booking',
      type: 'TravelPartial',
      message: 'A journey gives its starting point (travelFrom) and its longest time in minutes (travelMinutes), both',
      context: {},
    });
  }
}

/** A journey starts from a point, `latitude,longitude`, each in range. */
export class InvalidTravelFrom extends Exception {
  constructor(travelFrom: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidTravelFrom',
      message: 'A journey starts from a point: latitude,longitude, in degrees',
      context: { travelFrom },
    });
  }
}

/** A journey lasts a whole number of minutes, from 1 to 240. */
export class InvalidTravelMinutes extends Exception {
  constructor(travelMinutes: unknown) {
    super({
      service: 'Booking',
      type: 'InvalidTravelMinutes',
      message: 'A journey lasts a whole number of minutes, from 1 to 240',
      context: { travelMinutes },
    });
  }
}

/** A journey is by car (driving), by bike (cycling), on foot (walking) or by public transport (transit). */
export class UnknownTravelMode extends Exception {
  constructor(travelMode: unknown) {
    super({
      service: 'Booking',
      type: 'UnknownTravelMode',
      message: 'A journey is driving, cycling, walking or transit',
      context: { travelMode },
    });
  }
}

/** No travel-time service for this mode is configured on this server: such a journey is refused, and every other search runs. */
export class TravelTimesNotConfigured extends Exception {
  constructor(mode?: string) {
    super({
      service: 'Booking',
      type: 'TravelTimesNotConfigured',
      message: 'No travel-time service is configured on this server for this way of travelling',
      context: { mode },
    });
  }
}

/** The travel-time service did not answer, or not in a way that can be read; the search may be made again. */
export class TravelTimesUnavailable extends Exception {
  constructor(reason: string) {
    super({
      service: 'Booking',
      type: 'TravelTimesUnavailable',
      message: 'The travel times could not be read; try again',
      context: { reason },
    });
  }
}
