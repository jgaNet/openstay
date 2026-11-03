import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { IFavouritesRepository } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouritesRepository';
import { IListingRepository } from '@Contexts/Listings/Domain/Listing/Ports/IListingRepository';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

/**
 * The anti-corruption reaction to Accounts' word that an account closed (ADR 52): the host's listings are archived, and the
 * traveller's favourites are forgotten. Each listing is archived as its host, in the same transaction as the archive is
 * saved; a listing already archived is left as it is.
 */
export class AccountClosedIntegrationEventHandler extends EventHandler<AccountClosedIntegrationEvent> {
  constructor(
    private readonly listings: IListingRepository,
    private readonly favourites: IFavouritesRepository,
  ) {
    super();
  }

  async execute(event: AccountClosedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const accountId = event.payload.accountId;

    for (const listing of await this.listings.findByHost(accountId)) {
      if (listing.status === ListingStatus.ARCHIVED) continue;

      const archived = listing.archive({ id: listing.hostId, managesOrganisation: false });
      if (archived.isFailure()) return archived;

      const saved = await this.listings.save(listing);
      if (saved.isFailure()) return saved;
      publishDomainEvents(listing, context);
    }

    const favourites = await this.favourites.findByTraveller(accountId);
    if (favourites) {
      favourites.forget();
      const saved = await this.favourites.save(favourites);
      if (saved.isFailure()) return saved;
    }
    return Result.ok();
  }
}
