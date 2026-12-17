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

/** A draft or an unpublished experience is published: one already published is not published again. */
export class ExperienceCannotBePublished extends Exception {
  constructor(status: string) {
    super({
      service: 'Experiences',
      type: 'ExperienceCannotBePublished',
      message: 'Only a draft or an unpublished experience can be published',
      context: { status },
    });
  }
}

/**
 * An experience is published once it is described (its checklist), and translated once it is described, since a translation is in
 * another language than the one it is described in.
 */
export class ExperienceDescriptionMissing extends Exception {
  constructor(before = 'publishing it') {
    super({
      service: 'Experiences',
      type: 'ExperienceDescriptionMissing',
      message: `Describe the experience before ${before}`,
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

/** An experience is published once it is priced, free or at an indicative price (its checklist). */
export class ExperiencePriceMissing extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'ExperiencePriceMissing',
      message: 'Say whether the experience is free, or give its indicative price, before publishing it',
      context: {},
    });
  }
}

/** Only a published experience is unpublished. */
export class ExperienceNotPublished extends Exception {
  constructor(status: string) {
    super({
      service: 'Experiences',
      type: 'ExperienceNotPublished',
      message: 'Only a published experience can be unpublished',
      context: { status },
    });
  }
}

/** An archived experience is archived for good: nothing of it changes any more, its occurrences included. */
export class ExperienceIsArchived extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'ExperienceIsArchived',
      message: 'The experience is archived: it no longer changes',
      context: {},
    });
  }
}

/**
 * A translation is in another language than the experience's default one: the text in its default language is the experience's own,
 * which describing it changes.
 */
export class TranslationInDefaultLanguage extends Exception {
  constructor(language: string) {
    super({
      service: 'Experiences',
      type: 'TranslationInDefaultLanguage',
      message: 'The experience is described in this language: describe it again to change its own text',
      context: { language },
    });
  }
}

/**
 * An indicative price is free, or a price per adult that is a whole number above 0 and optionally a price per child that is a whole
 * number from 0, both at most 100,000,000 in the minor unit of its currency.
 */
export class InvalidPrice extends Exception {
  constructor(reason: string, given: unknown) {
    super({
      service: 'Experiences',
      type: 'InvalidPrice',
      message:
        'A price is free, or a whole number above 0 per adult and optionally a whole number from 0 per child, in the minor unit of its currency',
      context: { reason, given },
    });
  }
}

/** An experience is priced in a currency Akoste knows, by its code in capitals. */
export class UnknownCurrency extends Exception {
  constructor(currency: unknown) {
    super({
      service: 'Experiences',
      type: 'UnknownCurrency',
      message: 'The currency is one of CHF, EUR, GBP or JPY, in capitals',
      context: { currency },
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

/** An experience moderation suspended is not published by its organiser: only an administrator reinstates it. */
export class ExperienceIsSuspendedByModeration extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'ExperienceIsSuspendedByModeration',
      message: 'The experience is suspended by moderation, and only an administrator reinstates it',
      context: {},
    });
  }
}

/** Only an experience moderation suspended is reinstated. */
export class ExperienceNotSuspendedByModeration extends Exception {
  constructor() {
    super({
      service: 'Experiences',
      type: 'ExperienceNotSuspendedByModeration',
      message: 'Only an experience suspended by moderation is reinstated',
      context: {},
    });
  }
}

/** The note that reinstates an experience is 1 to 500 characters. */
export class InvalidReinstatementNote extends Exception {
  constructor(length: number | null) {
    super({
      service: 'Experiences',
      type: 'InvalidReinstatementNote',
      message: 'A note is 1 to 500 characters',
      context: { length },
    });
  }
}
