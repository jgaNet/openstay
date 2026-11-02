import { Exception } from '@Architecture/Domain';

const SERVICE = 'Booking';

/** A quote is given for a listing that is published: only a published listing can be booked. */
export class QuoteListingNotPublished extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'QuoteListingNotPublished',
      message: 'Only a published listing can be quoted',
      context: { listingId },
    });
  }
}

/** A quote is for at least one guest, a whole number of them. */
export class GuestsInvalid extends Exception {
  constructor({ guests }: { guests: number }) {
    super({
      service: SERVICE,
      type: 'GuestsInvalid',
      message: 'A quote is for at least one guest, a whole number of them',
      context: { guests },
    });
  }
}

/** A listing takes no more guests than its capacity. */
export class GuestsOverCapacity extends Exception {
  constructor({ guests, capacity }: { guests: number; capacity: number }) {
    super({
      service: SERVICE,
      type: 'GuestsOverCapacity',
      message: 'The listing takes no more guests than its capacity',
      context: { guests, capacity },
    });
  }
}

/** A stay does not start before today. */
export class CheckInInPast extends Exception {
  constructor({ checkIn, today }: { checkIn: string; today: string }) {
    super({
      service: SERVICE,
      type: 'CheckInInPast',
      message: 'A stay does not start before today',
      context: { checkIn, today },
    });
  }
}

/** A stay is as long as the listing takes: no shorter than its shortest stay, no longer than its longest. */
export class StayLengthOutOfLimits extends Exception {
  constructor({ nights, minNights, maxNights }: { nights: number; minNights: number; maxNights: number }) {
    super({
      service: SERVICE,
      type: 'StayLengthOutOfLimits',
      message: 'The stay is as long as the listing takes, between its shortest and its longest stay',
      context: { nights, minNights, maxNights },
    });
  }
}

/** A stay starts with the notice the listing takes, and no further ahead than it takes: its booking window. */
export class StayOutsideBookingWindow extends Exception {
  constructor({
    checkIn,
    notice,
    minNoticeDays,
    maxAdvanceDays,
  }: {
    checkIn: string;
    notice: number;
    minNoticeDays: number;
    maxAdvanceDays: number;
  }) {
    super({
      service: SERVICE,
      type: 'StayOutsideBookingWindow',
      message: 'A stay starts with the notice the listing takes, and no further ahead than it takes',
      context: { checkIn, notice, minNoticeDays, maxAdvanceDays },
    });
  }
}

/** Every night of a stay can be booked: a night the host blocked, or one already taken, cannot be quoted. */
export class NightUnavailable extends Exception {
  constructor({ night }: { night: string }) {
    super({
      service: SERVICE,
      type: 'NightUnavailable',
      message: 'Every night of the stay can be booked',
      context: { night },
    });
  }
}

/** The listing does not take a stay that starts on this day of the week (its check-in days leave it out). */
export class CheckInDayNotAllowed extends Exception {
  constructor({ checkIn, weekday }: { checkIn: string; weekday: string }) {
    super({
      service: SERVICE,
      type: 'CheckInDayNotAllowed',
      message: 'The listing does not take a stay that starts on this day of the week',
      context: { checkIn, weekday },
    });
  }
}

/** The listing does not take a stay that ends on this day of the week (its check-out days leave it out). */
export class CheckOutDayNotAllowed extends Exception {
  constructor({ checkOut, weekday }: { checkOut: string; weekday: string }) {
    super({
      service: SERVICE,
      type: 'CheckOutDayNotAllowed',
      message: 'The listing does not take a stay that ends on this day of the week',
      context: { checkOut, weekday },
    });
  }
}

/** Only a traveller asks for a quote. */
export class NotATraveller extends Exception {
  constructor() {
    super({ service: SERVICE, type: 'NotATraveller', message: 'Only a traveller asks for a quote' });
  }
}

/** The host of a listing does not quote its own stay. */
export class QuoteOwnListing extends Exception {
  constructor({ listingId }: { listingId: string }) {
    super({
      service: SERVICE,
      type: 'QuoteOwnListing',
      message: 'The host of a listing does not quote its own stay',
      context: { listingId },
    });
  }
}

/** A promotion code is refused when the listing has no code of that spelling, or it has no use left (docs/adr/0045-promotion-codes.md). */
export class PromotionCodeNotUsable extends Exception {
  constructor({ code }: { code: string }) {
    super({
      service: SERVICE,
      type: 'PromotionCodeNotUsable',
      message: 'The promotion code is unknown on this listing, or has no use left',
      context: { code },
    });
  }
}
