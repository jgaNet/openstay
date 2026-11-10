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

/** Only the host of the reviewed listing, or a manager of its organisation, replies to a review. */
export class NotTheListingHost extends Exception {
  constructor(reviewId: string) {
    super({
      service: 'Reviews',
      type: 'NotTheListingHost',
      message: 'Only the host of the reviewed listing, or a manager of its organisation, replies to a review',
      context: { reviewId },
    });
  }
}

/** A review is replied to once the two reviews of its stay are published: both written, or the window closed. */
export class ReviewNotPublished extends Exception {
  constructor(reviewId: string) {
    super({
      service: 'Reviews',
      type: 'ReviewNotPublished',
      message: "A review is replied to once its stay's reviews are published",
      context: { reviewId },
    });
  }
}

/** A review has one reply, which never changes. */
export class ReviewAlreadyReplied extends Exception {
  constructor(reviewId: string) {
    super({
      service: 'Reviews',
      type: 'ReviewAlreadyReplied',
      message: 'A review has one reply',
      context: { reviewId },
    });
  }
}

/** Only a traveller's review has a reply: a host's review of a guest has none, and the traveller replies to nothing. */
export class ReviewNotReplyable extends Exception {
  constructor(reviewId: string) {
    super({
      service: 'Reviews',
      type: 'ReviewNotReplyable',
      message: "Only a traveller's review has a reply",
      context: { reviewId },
    });
  }
}

/** A reply is 20 to 2,000 characters. */
export class InvalidReply extends Exception {
  constructor(length: number) {
    super({
      service: 'Reviews',
      type: 'InvalidReply',
      message: 'A reply is 20 to 2,000 characters',
      context: { length },
    });
  }
}
