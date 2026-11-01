import { CommandEvent } from '@Architecture/Domain';

export interface MoveListingToOrganisationPayload {
  listingId: string;
  organisationId: string;
}

/** A signed-in host moves one of their listings into an organisation they own. A listing is in one at most (ADR 27). */
export class MoveListingToOrganisationCommandEvent extends CommandEvent<MoveListingToOrganisationPayload> {}
