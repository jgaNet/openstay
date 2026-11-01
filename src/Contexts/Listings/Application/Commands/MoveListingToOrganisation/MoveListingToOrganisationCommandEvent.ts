import { CommandEvent } from '@Architecture/Domain';

/** A host moves one of their listings into an organisation of which the caller is the owner. */
export class MoveListingToOrganisationCommandEvent extends CommandEvent<{ id: string; organisationId: string }> {}
