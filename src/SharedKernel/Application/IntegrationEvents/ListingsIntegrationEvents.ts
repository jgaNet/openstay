import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** What Listings tells other contexts when a host moves a listing into an organisation, in its public words. */
export interface ListingMovedToOrganisationPayload {
  listingId: string;
  organisationId: string;
}

/** Published by Listings when a host moved one of their listings into an organisation: a listing is in one at most. */
export class ListingMovedToOrganisationIntegrationEvent extends IntegrationEvent<ListingMovedToOrganisationPayload> {}
