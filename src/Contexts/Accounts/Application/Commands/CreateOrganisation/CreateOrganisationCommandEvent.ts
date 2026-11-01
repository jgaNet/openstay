import { CommandEvent } from '@Architecture/Domain';

/** A host creates an organisation, of which the caller becomes the owner. */
export class CreateOrganisationCommandEvent extends CommandEvent<{ name: string }> {}
