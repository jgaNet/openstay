import { IListingReviewHistory, ListingReviewStory } from '@Contexts/Listings/Application/Ports/IListingReviewHistory';
import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';

/**
 * Answers Listings' IListingReviewHistory from Reviews' read model (ADR 167): the traveller's review of each stay, rated by the mean
 * of its three marks, and the host's review of the guest. Reviews owns them; this reads them and changes nothing.
 */
export class ReviewHistoryOfListings implements IListingReviewHistory {
  constructor(private readonly reviews: IStayReviewQueries) {}

  async ofListing(listingId: string): Promise<ListingReviewStory[]> {
    const stories: ListingReviewStory[] = [];
    for (const stay of await this.reviews.findByListing(listingId)) {
      if (stay.traveller) {
        const { cleanliness, accuracy, communication } = stay.traveller;
        stories.push({
          bookingId: stay.bookingId,
          travellerId: stay.travellerId,
          kind: 'stay',
          authorId: stay.traveller.authorId,
          rating: Math.round(((cleanliness + accuracy + communication) / 3) * 10) / 10,
          at: stay.traveller.createdAt,
          removed: stay.traveller.removed,
          repliedAt: stay.traveller.reply?.createdAt ?? null,
        });
      }
      if (stay.guest) {
        stories.push({
          bookingId: stay.bookingId,
          travellerId: stay.travellerId,
          kind: 'guest',
          authorId: stay.guest.authorId,
          rating: stay.guest.rating,
          at: stay.guest.createdAt,
          removed: stay.guest.removed,
          repliedAt: null,
        });
      }
    }
    return stories;
  }
}
