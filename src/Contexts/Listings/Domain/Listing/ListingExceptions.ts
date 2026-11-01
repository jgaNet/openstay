import { Exception } from '@Architecture/Domain';

type ListingRule =
  | 'InvalidTitle'
  | 'InvalidCity'
  | 'InvalidCapacity'
  | 'NightlyPriceTooLow'
  | 'InvalidCleaningFee'
  | 'UnknownCancellationPolicy'
  | 'NotAHost'
  | 'NotTheListingHost'
  | 'ListingIsArchived'
  | 'CannotPublish'
  | 'CannotSuspend'
  | 'InvalidStayLimits'
  | 'MinNightsAboveMaxNights'
  | 'InvalidTouristTax'
  | 'UnknownBookingMode';

/** Every refusal of the Listing aggregate, one `type` per rule. */
export class ListingException extends Exception {
  constructor(type: ListingRule, message: string, context?: unknown) {
    super({ service: 'Listings', type, message, context });
  }
}

export class InvalidTitle extends ListingException {
  constructor(title: unknown) {
    super('InvalidTitle', 'A title has 1 to 100 characters, not only spaces', { title });
  }
}

export class InvalidCity extends ListingException {
  constructor(city: unknown) {
    super('InvalidCity', 'A city is not blank', { city });
  }
}

export class InvalidCapacity extends ListingException {
  constructor(capacity: unknown) {
    super('InvalidCapacity', 'A capacity is a whole number of guests from 1 to 16', { capacity });
  }
}

export class NightlyPriceTooLow extends ListingException {
  constructor(nightlyPrice: unknown) {
    super('NightlyPriceTooLow', 'A nightly price is a whole number of cents, at least 100', { nightlyPrice });
  }
}

export class InvalidCleaningFee extends ListingException {
  constructor(cleaningFee: unknown) {
    super('InvalidCleaningFee', 'A cleaning fee is a whole number of cents, 0 or more', { cleaningFee });
  }
}

export class UnknownCancellationPolicy extends ListingException {
  constructor(cancellationPolicy: unknown) {
    super('UnknownCancellationPolicy', 'A cancellation policy is flexible, moderate or strict', {
      cancellationPolicy,
    });
  }
}

export class NotAHost extends ListingException {
  constructor(accountId: string) {
    super('NotAHost', 'Only a host creates a listing', { accountId });
  }
}

export class NotTheListingHost extends ListingException {
  constructor(listingId: string) {
    super('NotTheListingHost', 'Only its host changes a listing', { listingId });
  }
}

export class ListingIsArchived extends ListingException {
  constructor(listingId: string) {
    super('ListingIsArchived', 'An archived listing changes no more', { listingId });
  }
}

export class CannotPublish extends ListingException {
  constructor(listingId: string, status: string) {
    super('CannotPublish', 'Only a draft or a suspended listing is published', { listingId, status });
  }
}

export class CannotSuspend extends ListingException {
  constructor(listingId: string, status: string) {
    super('CannotSuspend', 'Only a published listing is suspended', { listingId, status });
  }
}

export class InvalidStayLimits extends ListingException {
  constructor(minNights: unknown, maxNights: unknown) {
    super('InvalidStayLimits', 'A stay limit is a whole number of nights from 1 to 365', { minNights, maxNights });
  }
}

export class MinNightsAboveMaxNights extends ListingException {
  constructor(minNights: number, maxNights: number) {
    super('MinNightsAboveMaxNights', 'The shortest stay is not above the longest', { minNights, maxNights });
  }
}

export class InvalidTouristTax extends ListingException {
  constructor(perGuestPerNight: unknown) {
    super('InvalidTouristTax', 'A tourist tax is a whole number of cents, 0 or more', { perGuestPerNight });
  }
}

export class UnknownBookingMode extends ListingException {
  constructor(mode: unknown) {
    super('UnknownBookingMode', 'A booking mode is instant or request', { mode });
  }
}
