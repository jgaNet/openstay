import { IResult } from '@Architecture/Domain';

import { StayReviews } from '@Contexts/Reviews/Domain/StayReview/StayReviews';

/** The reviews in the store, written and read as aggregates; a review is written once and never changed. */
export interface IStayReviewRepository {
  /** The review of the booking, or null when none has been written. */
  findByBooking(bookingId: string): Promise<StayReviews | null>;
  /** Writes a new review; it is refused when the booking already has one written under this write. */
  save(review: StayReviews): Promise<IResult<undefined>>;
}
