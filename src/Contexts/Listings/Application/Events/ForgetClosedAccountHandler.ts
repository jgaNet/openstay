import { publishDomainEvents } from '@Architecture/Application/DomainEvents';
import { EventHandler } from '@Architecture/Application/EventHandler';
import { ExecutionContext } from '@Architecture/Application/ExecutionContext';
import { IResult, Result } from '@Architecture/Domain';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { IFavourites } from '@Contexts/Listings/Application/Ports/IFavourites';
import { IListings } from '@Contexts/Listings/Application/Ports/IListings';

/**
 * When an account closes, its listings are archived and its favourites forgotten (feature 50, ADR 54). The archiving is the host's own
 * act, recorded as ListingArchived; the reaction runs in one transaction, so the listings and the favourites change together or not at all.
 */
export class ForgetClosedAccountHandler extends EventHandler<AccountClosedIntegrationEvent> {
  constructor(
    private listings: IListings,
    private favourites: IFavourites,
  ) {
    super();
  }

  async execute(event: AccountClosedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { accountId } = event.payload;
    for (const listing of await this.listings.loadOfHost(accountId)) {
      const archived = listing.archive({ actorId: accountId });
      if (archived.isFailure()) return archived;

      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
      publishDomainEvents(listing, context);
    }
    await this.favourites.forget(accountId);
    return Result.ok();
  }
}
