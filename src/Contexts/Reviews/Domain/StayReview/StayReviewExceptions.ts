import { Exception } from '@Architecture/Domain';

import type { ReviewRule } from './ReviewRules';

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

/** The messages each review rule's refusal says, by the rule's name (feature 61). */
const RULE_MESSAGES: Record<ReviewRule, string> = {
  COMMENT_TOO_SHORT: 'A comment or a reply is at least 20 characters',
  COMMENT_TOO_LONG: 'A comment or a reply is at most 2,000 characters',
  CONTACT_DETAILS: 'A comment or a reply carries no email address or phone number',
  LINK: 'A comment or a reply carries no link',
};

/**
 * A text breaks a review rule: a comment or a host's reply. The refusal is named by the rule, which is its type, so the operation's
 * `ERROR` and a refusal at once carry the same name (feature 61).
 */
export class BrokenReviewRule extends Exception {
  constructor(rule: ReviewRule, length: number) {
    super({
      service: 'Reviews',
      type: rule,
      message: RULE_MESSAGES[rule],
      context: { length },
    });
  }
}

/** A reason for reporting a review is 1 to 500 characters. */
export class InvalidReviewReportReason extends Exception {
  constructor(length: number) {
    super({
      service: 'Reviews',
      type: 'InvalidReviewReportReason',
      message: 'A reason for reporting a review is 1 to 500 characters',
      context: { length },
    });
  }
}

/** An account reports a review once. */
export class ReviewAlreadyReported extends Exception {
  constructor(reviewId: string) {
    super({
      service: 'Reviews',
      type: 'ReviewAlreadyReported',
      message: 'An account reports a review once',
      context: { reviewId },
    });
  }
}

/** A review is reported by an account other than its author, once it is published: the author reports none of their own. */
export class CannotReportThisReview extends Exception {
  constructor(reviewId: string) {
    super({
      service: 'Reviews',
      type: 'CannotReportThisReview',
      message: 'A review is reported by an account other than its author, once it is published',
      context: { reviewId },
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

/** An appreciation of a guest is one of the closed list a host chooses from (ADR 145). */
export class UnknownAppreciation extends Exception {
  constructor(value: unknown) {
    super({
      service: 'Reviews',
      type: 'UnknownAppreciation',
      message: 'An appreciation is one of the list a host chooses from',
      context: { value: String(value) },
    });
  }
}
