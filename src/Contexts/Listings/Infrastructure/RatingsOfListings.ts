import { IListingRatings, ListingRatingView } from '@Contexts/Listings/Application/Ports/IListingRatings';
import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { ratingsOfListings } from '@Contexts/Reviews/Domain/StayReview/Rating';

/**
 * Answers Listings' IListingRatings from Reviews' read model: the published traveller's reviews of each listing, averaged as Reviews
 * states them (ADR 61). Listings owns the question and the screen; Reviews owns the reviews, and this is the only place they are read
 * for Listings.
 */
export class RatingsOfListings implements IListingRatings {
  constructor(private readonly reviews: IStayReviewQueries) {}

  async findRatings(listingIds: string[], today: string): Promise<Map<string, ListingRatingView>> {
    const stays = await this.reviews.findByListings(listingIds);
    return new Map([...ratingsOfListings(stays, today)].map(([listingId, rating]) => [listingId, { ...rating }]));
  }
}
