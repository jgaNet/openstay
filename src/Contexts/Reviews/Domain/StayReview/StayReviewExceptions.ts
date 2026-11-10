import { Exception } from '@Architecture/Domain';

/** Only a stay that took place is reviewed: confirmed, checked out, and not lapsed unpaid. */
export class StayDidNotTakePlace extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Reviews',
      type: 'StayDidNotTakePlace',
      message: 'Only a stay that took place is reviewed',
      context: { bookingId },
    });
  }
}

/** A stay is reviewed from the day after its check-out, up to 14 days after it. */
export class OutsideReviewWindow extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Reviews',
      type: 'OutsideReviewWindow',
      message: 'A stay is reviewed from the day after its check-out, up to 14 days after it',
      context: { bookingId },
    });
  }
}

/** Only the traveller of a stay reviews it. */
export class NotTheTraveller extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Reviews',
      type: 'NotTheTraveller',
      message: 'Only the traveller of a stay reviews it',
      context: { bookingId },
    });
  }
}

/** Only the listing's host, or a manager of its organisation, reviews the guest of a stay. */
export class NotTheHost extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Reviews',
      type: 'NotTheHost',
      message: 'Only the host of the listing, or a manager of its organisation, reviews the guest',
      context: { bookingId },
    });
  }
}

/** A stay has one traveller's review, which never changes. */
export class StayAlreadyReviewed extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Reviews',
      type: 'StayAlreadyReviewed',
      message: 'A stay has one review',
      context: { bookingId },
    });
  }
}

/** A stay has one guest review, which never changes. */
export class GuestAlreadyReviewed extends Exception {
  constructor(bookingId: string) {
    super({
      service: 'Reviews',
      type: 'GuestAlreadyReviewed',
      message: 'A stay has one guest review',
      context: { bookingId },
    });
  }
}

/** Each rating is a whole number from 1 to 5. */
export class InvalidRating extends Exception {
  constructor(name: string, value: unknown) {
    super({
      service: 'Reviews',
      type: 'InvalidRating',
      message: 'Each rating is a whole number from 1 to 5',
      context: { name, value },
    });
  }
}

/** A comment is 20 to 2,000 characters. */
export class InvalidComment extends Exception {
  constructor(length: number) {
    super({
      service: 'Reviews',
      type: 'InvalidComment',
      message: 'A comment is 20 to 2,000 characters',
      context: { length },
    });
  }
}
