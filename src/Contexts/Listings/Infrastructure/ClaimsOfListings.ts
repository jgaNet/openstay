import { IListingClaims, ListingClaimStory } from '@Contexts/Listings/Application/Ports/IListingClaims';
import { IClaimQueries } from '@Contexts/Support/Domain/Claim/Ports/IClaimQueries';

/** Answers Listings' IListingClaims from Support's read model: the claims about each booking (ADR 167). Support owns them. */
export class ClaimsOfListings implements IListingClaims {
  constructor(private readonly claims: IClaimQueries) {}

  async ofBookings(bookingIds: string[]): Promise<ListingClaimStory[]> {
    const stories: ListingClaimStory[] = [];
    for (const bookingId of bookingIds) {
      for (const claim of await this.claims.listByBooking(bookingId)) {
        stories.push({
          claimId: claim.id,
          bookingId: claim.bookingId,
          kind: claim.kind,
          openedBy: claim.openedBy,
          amount: claim.amount,
          at: claim.createdAt,
          answer: claim.answer ? { by: claim.answer.by, at: claim.answer.at } : null,
          decision: claim.decision
            ? {
                outcome: claim.decision.outcome,
                by: claim.decision.by,
                at: claim.decision.at,
                amount: claim.decision.amount,
              }
            : null,
        });
      }
    }
    return stories;
  }
}
