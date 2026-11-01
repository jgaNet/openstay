import { CommandEvent } from '@Architecture/Domain';

export interface CreateOrganisationPayload {
  name: string;
}

/** A signed-in host creates an organisation, and is its owner. */
export class CreateOrganisationCommandEvent extends CommandEvent<CreateOrganisationPayload> {}
