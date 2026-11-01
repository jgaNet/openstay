import { EventHandler } from '@Architecture/Application';
import { Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import { ListingMovedToOrganisationIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingsIntegrationEvents';

import { IOrganisationRepository } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationRepository';

/**
 * Anti-corruption handler: a listing Listings moved into an organisation is held by that organisation here, in
 * Accounts' own words. The reaction runs in its own transaction, so the listing is held or not at all.
 */
export class ListingMovedToOrganisationIntegrationEventHandler extends EventHandler<ListingMovedToOrganisationIntegrationEvent> {
  constructor(private readonly organisations: IOrganisationRepository) {
    super();
  }

  async execute(event: ListingMovedToOrganisationIntegrationEvent): Promise<IResult<unknown>> {
    const { listingId, organisationId } = event.payload;
    const organisation = await this.organisations.findById(new Id(organisationId));
    if (!organisation) {
      return Result.fail(new NotFoundException('Accounts', 'Organisation not found', { id: organisationId }));
    }

    organisation.attachListing(listingId);
    return this.organisations.save(organisation);
  }
}
