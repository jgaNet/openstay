import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { isInReviewWindow } from './ReviewWindow';
import { StayReviewInput, StayReviewSnapshot } from './DTOs';
import { StayReviewedEvent } from './StayReviewEvents';
import { InvalidComment, InvalidRating, OutsideReviewWindow, StayDidNotTakePlace } from './StayReviewExceptions';

const RATINGS = ['cleanliness', 'accuracy', 'communication'] as const;
const MIN_COMMENT = 20;
const MAX_COMMENT = 2000;

type Data = Omit<StayReviewSnapshot, 'id' | 'version'>;

/**
 * The traveller's review of one stay, kept once per booking (ADR 59). Written in the window after the check-out, by the traveller
 * of a stay that took place; it never changes. The aggregate is keyed on the booking: the store keeps one review for it.
 */
export class StayReviews extends AggregateRoot {
  readonly #data: Data;

  private constructor(id: Id, data: Data, version: number) {
    super(id, version);
    this.#data = data;
  }

  /** Writes the review: refused unless the stay took place and today is in its window, and every rule of the review holds. */
  static create(input: StayReviewInput): IResult<StayReviews> {
    if (!input.tookPlace) return Result.fail(new StayDidNotTakePlace(input.bookingId));
    if (!isInReviewWindow(input.checkOut, input.today)) return Result.fail(new OutsideReviewWindow(input.bookingId));

    const ratings = { cleanliness: input.cleanliness, accuracy: input.accuracy, communication: input.communication };
    for (const name of RATINGS) {
      const value = ratings[name];
      if (!Number.isInteger(value) || value < 1 || value > 5) return Result.fail(new InvalidRating(name, value));
    }

    const length = Array.from(input.comment).length;
    if (length < MIN_COMMENT || length > MAX_COMMENT) return Result.fail(new InvalidComment(length));

    const id = Id.generate();
    const review = new StayReviews(
      id,
      {
        bookingId: input.bookingId,
        listingId: input.listingId,
        authorId: input.authorId,
        checkOut: input.checkOut,
        ...ratings,
        comment: input.comment,
        createdAt: input.at.toISOString(),
      },
      0,
    );
    review.record(StayReviewedEvent.set({ reviewId: id.value, bookingId: input.bookingId, authorId: input.authorId }));
    return Result.ok(review);
  }

  /** Rebuilds a review from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: StayReviewSnapshot): StayReviews {
    const { id, version, ...data } = snapshot;
    const bad = RATINGS.some(name => !Number.isInteger(data[name]) || data[name] < 1 || data[name] > 5);
    if (bad || Array.from(data.comment).length < MIN_COMMENT || Array.from(data.comment).length > MAX_COMMENT) {
      throw new Error(`Corrupted review ${id}`);
    }
    return new StayReviews(new Id(id), data, version);
  }

  get reviewId(): string {
    return this._id.value;
  }

  get bookingId(): string {
    return this.#data.bookingId;
  }

  toSnapshot(): StayReviewSnapshot {
    return { id: this._id.value, ...this.#data, version: this.version };
  }
}
