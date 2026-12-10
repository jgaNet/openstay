import { IStayReviewQueries } from '@Contexts/Reviews/Domain/StayReview/Ports/IStayReviewQueries';
import { isPublished } from '@Contexts/Reviews/Domain/StayReview/ReviewWindow';
import { IStayAppreciations } from '@Contexts/Accounts/Application/Ports/IStayAppreciations';

/**
 * Answers Accounts' StayAppreciations port from Reviews' read model (ADR 146): the appreciation a host gave with a guest review, once
 * that review is published as Reviews publishes it (ADR 60) and while no upheld report removed it. Accounts owns the question; this
 * is the only place Reviews' read model is read for it.
 */
export class AppreciationsOfStays implements IStayAppreciations {
  constructor(private readonly reviews: IStayReviewQueries) {}

  async appreciationsOf(travellerId: string, today: string): Promise<Map<string, string>> {
    const appreciations = new Map<string, string>();
    for (const stay of await this.reviews.findByTraveller(travellerId)) {
      const guest = stay.guest;
      if (!guest || guest.removed || guest.appreciation === null) continue;
      if (!isPublished(stay.checkOut, today, stay.traveller !== null)) continue;
      appreciations.set(stay.bookingId, guest.appreciation);
    }
    return appreciations;
  }
}
