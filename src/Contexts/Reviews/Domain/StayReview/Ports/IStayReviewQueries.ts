import { StayReviewsReadModel } from '@Contexts/Reviews/Domain/StayReview/StayReviewReadModels';

/** The reviews as the screens read them: the two reviews of a booking, and the stays whose reviews a listing or a traveller shows. */
export interface IStayReviewQueries {
  /** The two reviews of the booking, published or not, or null when there is no review of it at all. */
  findByBooking(bookingId: string): Promise<StayReviewsReadModel | null>;
  /** The stays of the listing whose traveller wrote a review, the traveller's written first. */
  findByListing(listingId: string): Promise<StayReviewsReadModel[]>;
  /** The stays of the traveller whose guest review was written, the most recently written first. */
  findByTraveller(travellerId: string): Promise<StayReviewsReadModel[]>;
  /** The stays of any of the listings whose traveller wrote a review, in no order the rating depends on; none when no listing is given. */
  findByListings(listingIds: string[]): Promise<StayReviewsReadModel[]>;
}
