import { Exception } from '@Architecture/Domain';

/**
 * Who may change an experience (the experience-catalog storm): the account that drafted it for itself, or, for an experience of an
 * organisation, the organisation's owner or one of its managers, as Accounts says it now. A viewer reads; anyone else does neither.
 */
export class NotAnExperienceOrganiser extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'NotAnExperienceOrganiser',
      message: 'Only the organiser of an experience, or an owner or a manager of its organisation, changes it',
      context: {},
    });
  }
}

/** An experience's title has 1 to 100 characters, and is not only spaces, as a listing's. */
export class InvalidTitle extends Exception {
  constructor(title: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidTitle',
      message: 'The title has 1 to 100 characters, and is not only spaces',
      context: { title },
    });
  }
}

/** An experience's description has 1 to 5,000 characters, and is not only spaces. */
export class InvalidDescription extends Exception {
  constructor(length: number) {
    super({
      service: 'Experiences',
      type: 'InvalidDescription',
      message: 'The description has 1 to 5,000 characters, and is not only spaces',
      context: { length },
    });
  }
}

/** The language an experience is described in is a tag: two or three letters, optionally a region (`fr`, `en-GB`), as a listing's. */
export class InvalidLanguage extends Exception {
  constructor(language: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidLanguage',
      message:
        'The language is a tag of two or three letters, optionally followed by a region, such as en, fr or en-GB',
      context: { language },
    });
  }
}

/** An experience has one to three distinct categories, each of the closed list (the experience-catalog storm). */
export class InvalidCategories extends Exception {
  constructor(categories: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidCategories',
      message:
        'An experience has one to three distinct categories among nature, culture, heritage, gastronomy, sport, relaxation, family, nightlife, workshops and shows-and-concerts',
      context: { categories },
    });
  }
}

/** An experience's place on the map is a latitude from −90 to 90 and a longitude from −180 to 180, in degrees, both finite. */
export class InvalidLocation extends Exception {
  constructor(location: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidLocation',
      message: 'The place is a latitude from -90 to 90 and a longitude from -180 to 180, in degrees',
      context: { location },
    });
  }
}

/** An experience's address has 1 to 500 characters, and is not only spaces. */
export class InvalidAddress extends Exception {
  constructor(address: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidAddress',
      message: 'The address has 1 to 500 characters, and is not only spaces',
      context: { address },
    });
  }
}

/** An experience's city has 1 to 100 characters, and is not only spaces. */
export class InvalidCity extends Exception {
  constructor(city: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidCity',
      message: 'The city has 1 to 100 characters, and is not only spaces',
      context: { city },
    });
  }
}

/** An experience is in one of the countries Akoste lists, by its code in capitals, as a listing is. */
export class InvalidCountry extends Exception {
  constructor(country: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidCountry',
      message: 'The country is one of AT, BE, CH, DE, ES, FR, GB, IE, IT, JP, LU, NL, PT or US, in capitals',
      context: { country },
    });
  }
}

/** The time zone of an experience's place is a name of the tz database, as a listing's. */
export class InvalidTimeZone extends Exception {
  constructor(timeZone: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidTimeZone',
      message: 'The time zone is a name of the tz database, such as Europe/Paris or America/New_York',
      context: { timeZone },
    });
  }
}

/** An experience is attended free, or booked at its organiser's own address; any other mode is refused (the experience-catalog storm). */
export class UnknownAccessMode extends Exception {
  constructor(mode: unknown) {
    super({
      service: 'Experiences',
      type: 'UnknownAccessMode',
      message: 'The access mode is free or external',
      context: { mode },
    });
  }
}

/** An experience booked at its organiser's carries the address where it is booked (the experience-catalog storm). */
export class BookingAddressMissing extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'BookingAddressMissing',
      message: 'An experience booked at its organiser’s carries the https address where it is booked',
      context: {},
    });
  }
}

/** The address where an experience is booked is an https address of at most 2,000 characters. */
export class InvalidBookingAddress extends Exception {
  constructor(bookingUrl: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidBookingAddress',
      message: 'The booking address is an https address of at most 2,000 characters',
      context: { bookingUrl },
    });
  }
}

/** Only a draft is published: an experience already published is not published again. */
export class ExperienceCannotBePublished extends Exception {
  constructor(status: string) {
    super({
      service: 'Experiences',
      type: 'ExperienceCannotBePublished',
      message: 'Only a draft experience can be published',
      context: { status },
    });
  }
}

/** An experience is published once it is described (its checklist). */
export class ExperienceDescriptionMissing extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'ExperienceDescriptionMissing',
      message: 'Describe the experience before publishing it',
      context: {},
    });
  }
}

/**
 * An experience is published once it is placed (its checklist), and its occurrences are scheduled once it is placed, in the time zone of
 * its place.
 */
export class ExperienceLocationMissing extends Exception {
  constructor(before = 'publishing it') {
    super({
      service: 'Experiences',
      type: 'ExperienceLocationMissing',
      message: `Place the experience before ${before}`,
      context: {},
    });
  }
}

/** An experience is published once its access mode is set (its checklist). */
export class ExperienceAccessMissing extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'ExperienceAccessMissing',
      message: 'Set how the experience is attended before publishing it',
      context: {},
    });
  }
}

/** An organiser publishes only once they have accepted the terms in force, as a host does (request 98). */
export class TermsNotAccepted extends Exception {
  constructor(version: string) {
    super({
      service: 'Experiences',
      type: 'TermsNotAccepted',
      message: 'Accept the current version of the terms before publishing an experience',
      context: { version },
    });
  }
}

/**
 * An experience's opening hours (the experience-catalog storm): for days of the week among mon to sun, at most six ranges a day, each
 * `HH:MM` to `HH:MM` in the time zone of its place, ending after it starts (at 24:00 at the latest, never past midnight), the ranges of
 * a day not overlapping; and at least one range when closed dates are given.
 */
export class InvalidOpeningHours extends Exception {
  constructor(reason: string, given: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidOpeningHours',
      message:
        'Opening hours give, for days among mon to sun, at most six ranges HH:MM to HH:MM each, ending after they start and by 24:00, not overlapping',
      context: { reason, given },
    });
  }
}

/** The dates an experience is closed are at most 366 distinct days of the calendar, each `YYYY-MM-DD`. */
export class InvalidClosedDates extends Exception {
  constructor(reason: string, given: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidClosedDates',
      message: 'The closed dates are at most 366 distinct days, each YYYY-MM-DD',
      context: { reason, given },
    });
  }
}

/**
 * An experience's best times to visit (the experience-catalog storm): at most 24, each for the whole year or for distinct months from 1
 * to 12, a range `HH:MM` to `HH:MM` of the day ending after it starts (by 24:00), and a crowd of quiet, moderate or busy.
 */
export class InvalidBestTimes extends Exception {
  constructor(reason: string, given: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidBestTimes',
      message:
        'Best times are at most 24, each for the whole year or for months 1 to 12, a range HH:MM to HH:MM ending after it starts, and a crowd of quiet, moderate or busy',
      context: { reason, given },
    });
  }
}
