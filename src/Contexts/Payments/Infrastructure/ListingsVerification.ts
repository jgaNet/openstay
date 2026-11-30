import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IListingVerification } from '@Contexts/Payments/Application/Ports/IListingVerification';

/**
 * Answers Payments' `IListingVerification` from Listings' read model: a listing is verified while its `verifiedAt` is set (ADR 73), and
 * a host has a verified listing when one of theirs is. Listings keeps the rule of the verification and of its loss; this only reads it
 * when a traveller asks for the direct transfer, or a host reads their bank details.
 */
export class ListingsVerification implements IListingVerification {
  constructor(private readonly listings: IListingQueries) {}

  async isVerified(listingId: string): Promise<boolean> {
    const listing = await this.listings.findView(listingId);
    return listing !== null && listing.verifiedAt !== null;
  }

  async hasVerifiedListing(hostId: string): Promise<boolean> {
    const listings = await this.listings.findByHost(hostId);
    return listings.some(listing => listing.verifiedAt !== null);
  }
}
