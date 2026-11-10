import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { isInReviewWindow, isPublished } from './ReviewWindow';
import { GuestReviewInput, OpenStayReviews, ReplyInput, StayReviewSnapshot, TravellerReviewInput } from './DTOs';
import { GuestReviewedEvent, ReviewRepliedEvent, StayReviewedEvent } from './StayReviewEvents';
import {
  GuestAlreadyReviewed,
  InvalidComment,
  InvalidRating,
  InvalidReply,
  OutsideReviewWindow,
  ReviewAlreadyReplied,
  ReviewNotPublished,
  ReviewNotReplyable,
  StayAlreadyReviewed,
  StayDidNotTakePlace,
} from './StayReviewExceptions';

const RATINGS = ['cleanliness', 'accuracy', 'communication'] as const;
const MIN_COMMENT = 20;
const MAX_COMMENT = 2000;

type Data = Omit<StayReviewSnapshot, 'id' | 'version'>;

function commentLength(comment: string): number {
  return Array.from(comment).length;
}

function isRating(value: unknown): boolean {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 5;
}

function isComment(comment: string): boolean {
  const length = commentLength(comment);
  return length >= MIN_COMMENT && length <= MAX_COMMENT;
}

/** A reply holds the same bounds as a comment: 20 to 2,000 characters. */
function isReplyText(text: string): boolean {
  return isComment(text);
}

/**
 * The two reviews of one stay, kept once per booking (ADR 60). The traveller reviews the stay and the listing's host, or a manager of its
 * organisation, reviews the guest; each review is written once, in the window after the check-out, and never changed. The reviews are
 * published together: a read decides that on the day asked (`isPublished`).
 */
export class StayReviews extends AggregateRoot {
  #data: Data;

  private constructor(id: Id, data: Data, version: number) {
    super(id, version);
    this.#data = data;
  }

  /** The reviews of a stay that has none yet: nothing is written and nothing is recorded; the first review is written on it. */
  static open(stay: OpenStayReviews): StayReviews {
    return new StayReviews(Id.generate(), { ...stay, traveller: null, guest: null }, 0);
  }

  /**
   * Writes the traveller's review: refused unless the stay took place, today is in its window, the ratings and the comment hold, and
   * the stay has no traveller's review yet. Returns the review's id.
   */
  reviewByTraveller(input: TravellerReviewInput): IResult<string> {
    if (this.#data.traveller) return Result.fail(new StayAlreadyReviewed(this.#data.bookingId));
    if (!input.tookPlace) return Result.fail(new StayDidNotTakePlace(this.#data.bookingId));
    if (!isInReviewWindow(this.#data.checkOut, input.today)) {
      return Result.fail(new OutsideReviewWindow(this.#data.bookingId));
    }

    const ratings = { cleanliness: input.cleanliness, accuracy: input.accuracy, communication: input.communication };
    for (const name of RATINGS) {
      const value = ratings[name];
      if (!isRating(value)) return Result.fail(new InvalidRating(name, value));
    }
    if (!isComment(input.comment)) return Result.fail(new InvalidComment(commentLength(input.comment)));

    const id = Id.generate().value;
    this.#data = {
      ...this.#data,
      traveller: {
        id,
        authorId: input.authorId,
        ...ratings,
        comment: input.comment,
        createdAt: input.at.toISOString(),
        reply: null,
      },
    };
    this.record(StayReviewedEvent.set({ reviewId: id, bookingId: this.#data.bookingId, authorId: input.authorId }));
    return Result.ok(id);
  }

  /**
   * Writes the guest review: refused unless the stay took place, today is in its window, the rating and the comment hold, and the stay
   * has no guest review yet. The caller's right to write it (the host, or a manager) is decided before, by the handler. Returns the
   * review's id.
   */
  reviewByGuest(input: GuestReviewInput): IResult<string> {
    if (this.#data.guest) return Result.fail(new GuestAlreadyReviewed(this.#data.bookingId));
    if (!input.tookPlace) return Result.fail(new StayDidNotTakePlace(this.#data.bookingId));
    if (!isInReviewWindow(this.#data.checkOut, input.today)) {
      return Result.fail(new OutsideReviewWindow(this.#data.bookingId));
    }
    if (!isRating(input.rating)) return Result.fail(new InvalidRating('rating', input.rating));
    if (!isComment(input.comment)) return Result.fail(new InvalidComment(commentLength(input.comment)));

    const id = Id.generate().value;
    this.#data = {
      ...this.#data,
      guest: {
        id,
        authorId: input.authorId,
        rating: input.rating,
        comment: input.comment,
        createdAt: input.at.toISOString(),
      },
    };
    this.record(GuestReviewedEvent.set({ reviewId: id, bookingId: this.#data.bookingId, authorId: input.authorId }));
    return Result.ok(id);
  }

  /**
   * Writes the host's reply to the traveller's review: refused when the id is not the traveller's review (a guest review has no reply),
   * unless the two reviews of the stay are published on `today`, when the review has no reply yet, and when the text holds. The caller's
   * right to reply (the host, or a manager) is decided before, by the handler. The reply never changes.
   */
  replyToTravellerReview(input: ReplyInput): IResult<undefined> {
    const traveller = this.#data.traveller;
    if (!traveller || traveller.id !== input.reviewId) return Result.fail(new ReviewNotReplyable(input.reviewId));
    if (!isPublished(this.#data.checkOut, input.today, this.#data.guest !== null)) {
      return Result.fail(new ReviewNotPublished(input.reviewId));
    }
    if (traveller.reply) return Result.fail(new ReviewAlreadyReplied(input.reviewId));
    if (!isReplyText(input.text)) return Result.fail(new InvalidReply(commentLength(input.text)));

    this.#data = {
      ...this.#data,
      traveller: { ...traveller, reply: { text: input.text, createdAt: input.at.toISOString() } },
    };
    this.record(
      ReviewRepliedEvent.set({ reviewId: traveller.id, bookingId: this.#data.bookingId, authorId: input.authorId }),
    );
    return Result.ok();
  }

  /** Rebuilds the reviews from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: StayReviewSnapshot): StayReviews {
    const { id, version, ...data } = snapshot;
    const { traveller, guest } = data;
    const badTraveller =
      traveller !== null &&
      (RATINGS.some(name => !isRating(traveller[name])) ||
        !isComment(traveller.comment) ||
        (traveller.reply !== null && !isReplyText(traveller.reply.text)));
    const badGuest = guest !== null && (!isRating(guest.rating) || !isComment(guest.comment));
    if (badTraveller || badGuest) throw new Error(`Corrupted reviews ${id}`);
    return new StayReviews(new Id(id), { ...data }, version);
  }

  get bookingId(): string {
    return this.#data.bookingId;
  }

  get listingId(): string {
    return this.#data.listingId;
  }

  toSnapshot(): StayReviewSnapshot {
    return { id: this._id.value, ...this.#data, version: this.version };
  }
}
