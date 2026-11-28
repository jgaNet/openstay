import { IResult } from '@Architecture/Domain';

import { StayReviews } from '@Contexts/Reviews/Domain/StayReview/StayReviews';

/** The stays' reviews in the store, read and written as aggregates: each review is written once and never changed. */
export interface IStayReviewRepository {
  /** The reviews of the booking, or null when none has been written. */
  findByBooking(bookingId: string): Promise<StayReviews | null>;
  /** The reviews holding the review with this id, the traveller's or the guest's, or null when no stay has it. */
  findByReview(reviewId: string): Promise<StayReviews | null>;
  /** Writes the aggregate at the version it was read at; it is refused when the stored one has moved on (a ConcurrencyConflict). */
  save(reviews: StayReviews): Promise<IResult<undefined>>;
}
