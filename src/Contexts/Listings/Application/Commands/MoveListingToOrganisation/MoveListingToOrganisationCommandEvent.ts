import { CommandEvent } from '@Architecture/Domain';

/** Asks for the host's listing to be moved into an organisation, which its caller owns. */
export class MoveListingToOrganisationCommandEvent extends CommandEvent<{
  listingId: string;
  organisationId: string;
}> {}
