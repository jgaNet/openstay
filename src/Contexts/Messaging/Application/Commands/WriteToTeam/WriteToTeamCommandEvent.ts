import { CommandEvent } from '@Architecture/Domain';

/** Asks to write `text` to the OpenStay team, in the caller's conversation with it (ADR 133). */
export class WriteToTeamCommandEvent extends CommandEvent<{ text: string }> {}
