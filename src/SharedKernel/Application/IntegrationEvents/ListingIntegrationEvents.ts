import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A host moved a listing into an organisation: the listing and the organisation it is now in. Listings publishes it; Accounts
 * records the listing in the organisation's list (ADR 27).
 */
export interface ListingMovedToOrganisationPayload {
  listingId: string;
  organisationId: string;
}

export class ListingMovedToOrganisationIntegrationEvent extends IntegrationEvent<ListingMovedToOrganisationPayload> {}
