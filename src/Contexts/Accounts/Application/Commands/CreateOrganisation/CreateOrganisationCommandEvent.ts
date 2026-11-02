import { CommandEvent } from '@Architecture/Domain';

/** Asks for an organisation to be created, by a host, with its name. */
export class CreateOrganisationCommandEvent extends CommandEvent<{ name: string }> {}
