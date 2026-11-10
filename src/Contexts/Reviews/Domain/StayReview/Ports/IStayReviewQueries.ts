import { StayReviewReadModel } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

/** The reviews as the screens read them: any review of a booking, and the published ones of a listing. */
export interface IStayReviewQueries {
  /** The review of the booking, published or not, or null when there is none. */
  findByBooking(bookingId: string): Promise<StayReviewReadModel | null>;
  /** The reviews of the listing published on `today`, the most recently written first. */
  findPublishedByListing(listingId: string, today: string): Promise<StayReviewReadModel[]>;
}
