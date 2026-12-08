import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IHostAccounts } from '@Contexts/Messaging/Application/Ports/IHostAccounts';

/** Answers Messaging's IHostAccounts from Listings' read model (ADR 133): every account hosting a listing that is not archived. */
export class ListingsHostAccounts implements IHostAccounts {
  constructor(private readonly listings: IListingQueries) {}

  hostIds(): Promise<string[]> {
    return this.listings.findHostIds();
  }
}
