import { Exception } from '@Architecture/Domain';

import { ListingStatus } from './ListingStatus';

/** The refusals of the Listing aggregate: one class per rule, so that a client can act on each differently. */
export class InvalidTitle extends Exception {
  constructor(title: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidTitle',
      message: 'The title has 1 to 100 characters, and is not only spaces',
      context: { title },
    });
  }
}

export class InvalidCity extends Exception {
  constructor(city: unknown) {
    super({ service: 'Listings', type: 'InvalidCity', message: 'The city is not blank', context: { city } });
  }
}

export class InvalidCapacity extends Exception {
  constructor(capacity: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidCapacity',
      message: 'The capacity is a whole number of guests, from 1 to 16',
      context: { capacity },
    });
  }
}

export class InvalidNightlyPrice extends Exception {
  constructor(nightlyPrice: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidNightlyPrice',
      message: 'The nightly price is a whole number of cents, at least 100',
      context: { nightlyPrice },
    });
  }
}

export class InvalidCleaningFee extends Exception {
  constructor(cleaningFee: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidCleaningFee',
      message: 'The cleaning fee is a whole number of cents, 0 or more',
      context: { cleaningFee },
    });
  }
}

export class InvalidCancellationPolicy extends Exception {
  constructor(cancellationPolicy: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidCancellationPolicy',
      message: 'The cancellation policy is flexible, moderate or strict',
      context: { cancellationPolicy },
    });
  }
}

/** Only an account that is a host may draft a listing. */
export class NotAHost extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'NotAHost', message: 'Only a host may draft a listing' });
  }
}

/** Only the host of a listing changes it. */
export class NotYourListing extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'NotYourListing', message: 'Only the host of a listing changes it' });
  }
}

export class ListingIsArchived extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'ListingIsArchived', message: 'The listing is archived and changes no more' });
  }
}

export class ListingCannotBePublished extends Exception {
  constructor(status: ListingStatus) {
    super({
      service: 'Listings',
      type: 'ListingCannotBePublished',
      message: 'Only a draft or a suspended listing can be published',
      context: { status },
    });
  }
}

export class ListingCannotBeSuspended extends Exception {
  constructor(status: ListingStatus) {
    super({
      service: 'Listings',
      type: 'ListingCannotBeSuspended',
      message: 'Only a published listing can be suspended',
      context: { status },
    });
  }
}

/** A stay limit is a whole number of nights, from 1 to 365. */
export class InvalidStayLimit extends Exception {
  constructor(which: 'minNights' | 'maxNights', value: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidStayLimit',
      message: `The ${which} is a whole number of nights, from 1 to 365`,
      context: { [which]: value },
    });
  }
}

/** The tourist tax is a whole number of cents per guest and per night, 0 or more. */
export class InvalidTouristTax extends Exception {
  constructor(perGuestPerNight: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidTouristTax',
      message: 'The tourist tax is a whole number of cents per guest and per night, 0 or more',
      context: { perGuestPerNight },
    });
  }
}

/** A listing is booked instantly or on request, and no other way. */
export class InvalidBookingMode extends Exception {
  constructor(mode: unknown) {
    super({
      service: 'Listings',
      type: 'InvalidBookingMode',
      message: 'A listing is booked instant or request',
      context: { mode },
    });
  }
}

/** The shortest stay is not above the longest. */
export class StayLimitsInverted extends Exception {
  constructor(minNights: unknown, maxNights: unknown) {
    super({
      service: 'Listings',
      type: 'StayLimitsInverted',
      message: 'The shortest stay is not longer than the longest',
      context: { minNights, maxNights },
    });
  }
}
