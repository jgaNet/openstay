import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { isAppreciation } from './Appreciation';
import { isInReviewWindow, isPublished } from './ReviewWindow';
import {
  GuestReviewInput,
  AkosteReviews,
  ReplyInput,
  ReviewReportInput,
  StayReviewSnapshot,
  TravellerReviewInput,
} from './DTOs';
import {
  GuestReviewedEvent,
  ReviewRemovedEvent,
  ReviewRestoredEvent,
  ReviewRepliedEvent,
  ReviewReportedEvent,
  StayReviewedEvent,
} from './StayReviewEvents';
import {
  CannotReportThisReview,
  GuestAlreadyReviewed,
  InvalidRating,
  OutsideReviewWindow,
  ReviewAlreadyReplied,
  ReviewAlreadyReported,
  ReviewNotPublished,
  ReviewNotReplyable,
  StayAlreadyReviewed,
  StayDidNotTakePlace,
  UnknownAppreciation,
} from './StayReviewExceptions';
import { REVIEW_RULES, checkReportReason, checkReviewText } from './ReviewRules';

const RATINGS = ['cleanliness', 'accuracy', 'communication'] as const;

type Data = Omit<StayReviewSnapshot, 'id' | 'version'>;

/** Which of the stay's reviews a review id is, and who wrote it. */
interface ReviewOf {
  kind: 'stay' | 'guest';
  authorId: string;
  removed: boolean;
}

function isRating(value: unknown): boolean {
  return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 5;
}

/** A stored text is within the bounds the rules set for a comment; the rules themselves hold what is written, not what is stored. */
function withinBounds(text: string): boolean {
  const length = [...text].length;
  return length >= REVIEW_RULES.minLength && length <= REVIEW_RULES.maxLength;
}

/**
 * The two reviews of one stay, kept once per booking (ADR 60). The traveller reviews the stay and the listing's host, or a manager of its
 * organisation, reviews the guest; each review is written once, in the window after the check-out, and never changed. The reviews are
 * published together: a read decides that on the day asked (`isPublished`). A published review may be reported once by each account
 * other than its author (ADR 63).
 */
export class StayReviews extends AggregateRoot {
  #data: Data;

  private constructor(id: Id, data: Data, version: number) {
    super(id, version);
    this.#data = data;
  }

  /** The reviews of a stay that has none yet: nothing is written and nothing is recorded; the first review is written on it. */
  static open(stay: AkosteReviews): StayReviews {
    return new StayReviews(Id.generate(), { ...stay, traveller: null, guest: null, reports: [] }, 0);
  }

  /**
   * Writes the traveller's review: refused unless the stay took place, today is in its window, the ratings hold, the comment holds the
   * rules (feature 61), and the stay has no traveller's review yet. Returns the review's id.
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
    const comment = checkReviewText(input.comment);
    if (comment.isFailure()) return Result.fail(comment.error);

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
        removed: false,
      },
    };
    this.record(StayReviewedEvent.set({ reviewId: id, bookingId: this.#data.bookingId, authorId: input.authorId }));
    return Result.ok(id);
  }

  /**
   * Writes the guest review: refused unless the stay took place, today is in its window, the rating holds, the comment holds the rules,
   * and the stay has no guest review yet. The caller's right to write it (the host, or a manager) is decided before, by the handler.
   * Returns the review's id.
   */
  reviewByGuest(input: GuestReviewInput): IResult<string> {
    if (this.#data.guest) return Result.fail(new GuestAlreadyReviewed(this.#data.bookingId));
    if (!input.tookPlace) return Result.fail(new StayDidNotTakePlace(this.#data.bookingId));
    if (!isInReviewWindow(this.#data.checkOut, input.today)) {
      return Result.fail(new OutsideReviewWindow(this.#data.bookingId));
    }
    if (!isRating(input.rating)) return Result.fail(new InvalidRating('rating', input.rating));
    const comment = checkReviewText(input.comment);
    if (comment.isFailure()) return Result.fail(comment.error);
    const appreciation = input.appreciation ?? null;
    if (appreciation !== null && !isAppreciation(appreciation))
      return Result.fail(new UnknownAppreciation(appreciation));

    const id = Id.generate().value;
    this.#data = {
      ...this.#data,
      guest: {
        id,
        authorId: input.authorId,
        rating: input.rating,
        comment: input.comment,
        appreciation,
        createdAt: input.at.toISOString(),
        removed: false,
      },
    };
    this.record(GuestReviewedEvent.set({ reviewId: id, bookingId: this.#data.bookingId, authorId: input.authorId }));
    return Result.ok(id);
  }

  /**
   * Writes the host's reply to the traveller's review: refused when the id is not the traveller's review (a guest review has no reply),
   * unless the two reviews of the stay are published on `today`, when the review has no reply yet, and when the text holds the rules.
   * The caller's right to reply (the host, or a manager) is decided before, by the handler. The reply never changes.
   */
  replyToTravellerReview(input: ReplyInput): IResult<undefined> {
    const traveller = this.#data.traveller;
    if (!traveller || traveller.id !== input.reviewId) return Result.fail(new ReviewNotReplyable(input.reviewId));
    if (traveller.removed) return Result.fail(new NotFoundException('Reviews', 'Review not found'));
    if (!isPublished(this.#data.checkOut, input.today, this.#data.guest !== null)) {
      return Result.fail(new ReviewNotPublished(input.reviewId));
    }
    if (traveller.reply) return Result.fail(new ReviewAlreadyReplied(input.reviewId));
    const text = checkReviewText(input.text);
    if (text.isFailure()) return Result.fail(text.error);

    this.#data = {
      ...this.#data,
      traveller: { ...traveller, reply: { text: input.text, createdAt: input.at.toISOString() } },
    };
    this.record(
      ReviewRepliedEvent.set({ reviewId: traveller.id, bookingId: this.#data.bookingId, authorId: input.authorId }),
    );
    return Result.ok();
  }

  /**
   * Reports a published review of this stay, for a reason of 1 to 500 characters, by an account other than its author, once per account
   * (ADR 63). A review that is not published on `today` does not exist for anyone but its author: for anyone else it is a not-found. The
   * author reports no review. Returns the report's id, born here.
   */
  reportReview(input: ReviewReportInput): IResult<string> {
    const review = this.#reviewOf(input.reviewId);
    if (!review || review.removed) return Result.fail(new NotFoundException('Reviews', 'Review not found'));

    const published = isPublished(this.#data.checkOut, input.today, this.#data.guest !== null);
    if (!published && review.authorId !== input.reporterId) {
      return Result.fail(new NotFoundException('Reviews', 'Review not found'));
    }
    if (review.authorId === input.reporterId) return Result.fail(new CannotReportThisReview(input.reviewId));

    const reason = checkReportReason(input.reason);
    if (reason.isFailure()) return Result.fail(reason.error);

    const again = this.#data.reports.some(
      each => each.reviewId === input.reviewId && each.reporterId === input.reporterId,
    );
    if (again) return Result.fail(new ReviewAlreadyReported(input.reviewId));

    const id = Id.generate().value;
    const reportedAt = input.at.toISOString();
    this.#data = {
      ...this.#data,
      reports: [
        ...this.#data.reports,
        { id, reviewId: input.reviewId, reporterId: input.reporterId, reason: input.reason, reportedAt },
      ],
    };
    this.record(
      ReviewReportedEvent.set({
        reportId: id,
        reviewId: input.reviewId,
        reviewKind: review.kind,
        bookingId: this.#data.bookingId,
        authorId: review.authorId,
        reporterId: input.reporterId,
        reason: input.reason,
        reportedAt,
      }),
    );
    return Result.ok(id);
  }

  /**
   * Removes the review with this id, the traveller's or the guest's, with its reply, because an administrator upheld a report of it
   * (feature 65). Its slot stays taken, so its author cannot write it again. A review already removed is left as it is: the fact is
   * recorded once, and the result is `false`; the first removal gives `true`. A review the stay does not have is a not-found.
   */
  removeUpheld(reviewId: string): IResult<boolean> {
    const review = this.#reviewOf(reviewId);
    if (!review) return Result.fail(new NotFoundException('Reviews', 'Review not found'));
    if (review.removed) return Result.ok(false);

    const traveller = this.#data.traveller;
    const guest = this.#data.guest;
    this.#data = {
      ...this.#data,
      traveller: traveller && traveller.id === reviewId ? { ...traveller, removed: true } : traveller,
      guest: guest && guest.id === reviewId ? { ...guest, removed: true } : guest,
    };
    this.record(ReviewRemovedEvent.set({ reviewId, bookingId: this.#data.bookingId, authorId: review.authorId }));
    return Result.ok(true);
  }

  /**
   * The decision that removed the review was reversed on appeal (ADR 154): it is shown again, with its reply, and counts in the ratings
   * again. A review not removed is left as it is, and the result is `false`; the first restoring gives `true`. A review the stay does
   * not have is a not-found.
   */
  restoreUpheld(reviewId: string): IResult<boolean> {
    const review = this.#reviewOf(reviewId);
    if (!review) return Result.fail(new NotFoundException('Reviews', 'Review not found'));
    if (!review.removed) return Result.ok(false);

    const traveller = this.#data.traveller;
    const guest = this.#data.guest;
    this.#data = {
      ...this.#data,
      traveller: traveller && traveller.id === reviewId ? { ...traveller, removed: false } : traveller,
      guest: guest && guest.id === reviewId ? { ...guest, removed: false } : guest,
    };
    this.record(ReviewRestoredEvent.set({ reviewId, bookingId: this.#data.bookingId, authorId: review.authorId }));
    return Result.ok(true);
  }

  /** The review with this id, the traveller's or the guest's, who wrote it and whether it is removed; `null` when the stay has no such review. */
  #reviewOf(reviewId: string): ReviewOf | null {
    const traveller = this.#data.traveller;
    if (traveller && traveller.id === reviewId) {
      return { kind: 'stay', authorId: traveller.authorId, removed: traveller.removed };
    }
    const guest = this.#data.guest;
    if (guest && guest.id === reviewId) return { kind: 'guest', authorId: guest.authorId, removed: guest.removed };
    return null;
  }

  /** Rebuilds the reviews from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: StayReviewSnapshot): StayReviews {
    const { id, version, ...data } = snapshot;
    const { traveller, guest } = data;
    const badTraveller =
      traveller !== null &&
      (RATINGS.some(name => !isRating(traveller[name])) ||
        !withinBounds(traveller.comment) ||
        (traveller.reply !== null && !withinBounds(traveller.reply.text)));
    const badGuest = guest !== null && (!isRating(guest.rating) || !withinBounds(guest.comment));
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
