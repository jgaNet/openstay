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

export class InvalidAmenity extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidAmenity',
      message: 'An amenity is one of wifi, kitchen, parking, washer, air-conditioning, heating, pool or workspace',
    });
  }
}

export class RepeatedAmenity extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'RepeatedAmenity', message: 'An amenity is named once' });
  }
}

export class InvalidHouseRule extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidHouseRule',
      message: 'Pets, smoking and events are each allowed or not',
    });
  }
}

export class InvalidCheckInTime extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidCheckInTime',
      message: 'A check-in time is HH:MM, from 00:00 to 23:59',
    });
  }
}

export class InvalidCheckOutTime extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidCheckOutTime',
      message: 'A check-out time is HH:MM, from 00:00 to 23:59',
    });
  }
}

export class InvalidLatitude extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidLatitude',
      message: 'A latitude is a number of degrees from -90 to 90',
    });
  }
}

export class InvalidLongitude extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidLongitude',
      message: 'A longitude is a number of degrees from -180 to 180',
    });
  }
}

export class InvalidSeasonDate extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidSeasonDate',
      message: 'A season runs between real days, written YYYY-MM-DD',
    });
  }
}

export class NoNightInSeason extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NoNightInSeason',
      message: 'A season has at least one night: its end is after its start',
    });
  }
}

export class TooManyNightsInSeason extends Exception {
  constructor() {
    super({ service: 'Listings', type: 'TooManyNightsInSeason', message: 'A season has at most 365 nights' });
  }
}

export class InvalidSeasonalPrice extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidSeasonalPrice',
      message: 'A seasonal price is a whole number of cents, at least 100',
    });
  }
}

export class InvalidDiscount extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidDiscount',
      message: 'A discount is a whole percentage from 0 to 50, for the weekly and for the monthly stay',
    });
  }
}

export class InvalidNoticeDays extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidNoticeDays',
      message: 'The notice a stay needs is a whole number of days from 0 to 30',
    });
  }
}

export class InvalidAdvanceDays extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'InvalidAdvanceDays',
      message: 'The days ahead a stay may start are a whole number from 1 to 730',
    });
  }
}

export class NoticeAboveAdvance extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NoticeAboveAdvance',
      message: 'The notice a stay needs is longer than the days ahead it may start',
    });
  }
}

export class NoArrivalDays extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NoArrivalDays',
      message: 'A stay starts and ends on at least one day of the week',
    });
  }
}

export class UnknownArrivalDay extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'UnknownArrivalDay',
      message: 'An arrival day is a day of the week, from monday to sunday',
    });
  }
}

export class NoListingNamed extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NoListingNamed',
      message: 'A change of several listings names at least one listing',
    });
  }
}

export class ListingAlreadyInOrganisation extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'ListingAlreadyInOrganisation',
      message: 'A listing belongs to one organisation at most',
    });
  }
}

export class NotTheOrganisationOwner extends Exception {
  constructor() {
    super({
      service: 'Listings',
      type: 'NotTheOrganisationOwner',
      message: 'Only the owner of an organisation moves a listing into it',
    });
  }
}
