import { CommandEvent } from '@Architecture/Domain';

/** Asks for an experience to be drafted, for the caller or for an organisation it owns or manages. Its answer is the new id. */
export class DraftExperienceCommandEvent extends CommandEvent<{
  /** The organisation it is drafted for; left out, the caller's own. */
  organisationId?: string;
}> {}
