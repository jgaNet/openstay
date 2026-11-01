import { Exception } from '@Architecture/Domain';

export class InvalidTitle extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidTitle',
      message: 'A title has 1 to 100 characters, and is not only spaces',
    });
  }
}

export class BlankCity extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'BlankCity', message: 'A city is not blank' });
  }
}

export class InvalidCapacity extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'InvalidCapacity', message: 'A capacity is a whole number from 1 to 16' });
  }
}

export class InvalidNightlyPrice extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidNightlyPrice',
      message: 'A nightly price is a whole number of cents, at least 100',
    });
  }
}

export class InvalidCleaningFee extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidCleaningFee',
      message: 'A cleaning fee is a whole number of cents, 0 or more',
    });
  }
}

export class UnknownCancellationPolicy extends Exception {
  constructor({ policy }: { policy: string }) {
    super({
      service: 'Listings',
      type: 'UnknownCancellationPolicy',
      message: 'A cancellation policy is flexible, moderate or strict',
      context: { policy },
    });
  }
}

export class NotAHost extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'NotAHost', message: 'Only a host lets a place' });
  }
}

export class NotTheHost extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'NotTheHost', message: 'Only the host of a listing changes it' });
  }
}

export class ListingArchived extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'ListingArchived', message: 'An archived listing changes no more' });
  }
}

export class ListingAlreadyPublished extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'ListingAlreadyPublished', message: 'The listing is already published' });
  }
}

export class ListingNotPublished extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'ListingNotPublished', message: 'Only a published listing is suspended' });
  }
}

export class InvalidMinNights extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidMinNights',
      message: 'The shortest stay is a whole number of nights, from 1 to 365',
    });
  }
}

export class InvalidMaxNights extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidMaxNights',
      message: 'The longest stay is a whole number of nights, from 1 to 365',
    });
  }
}

export class MinNightsAboveMax extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'MinNightsAboveMax',
      message: 'The shortest stay is not longer than the longest',
    });
  }
}

export class InvalidTouristTax extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidTouristTax',
      message: 'A tourist tax is a whole number of cents per guest and night, 0 or more',
    });
  }
}

export class InvalidBookingMode extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidBookingMode',
      message: 'A booking mode is instant or request',
    });
  }
}
