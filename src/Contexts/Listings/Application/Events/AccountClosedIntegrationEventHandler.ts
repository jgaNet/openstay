import { EventHandler, ExecutionContext } from '@Architecture/Application';
import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { IResult } from '@Architecture/Domain';

import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountsIntegrationEvents';

import { IFavouritesRepository } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouritesRepository';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';

/**
 * Accounts says an account closed: each listing it hosts is archived, and its favourites are forgotten, in the transaction of
 * this reaction (docs/adr/0051-closing-an-account.md). Nothing is shown of a closed account's listings afterwards.
 */
export class AccountClosedIntegrationEventHandler extends EventHandler<AccountClosedIntegrationEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly favourites: IFavouritesRepository,
  ) {
    super();
  }

  async execute(event: AccountClosedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { accountId } = event.payload;

    for (const listing of await this.listings.findByHost(accountId)) {
      const archived = listing.archive();
      if (archived.isFailure()) return archived;

      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
      publishDomainEvents(listing, context);
    }

    return this.favourites.forget(accountId);
  }
}
