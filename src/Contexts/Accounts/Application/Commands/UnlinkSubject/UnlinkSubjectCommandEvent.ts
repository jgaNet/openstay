import { CommandEvent } from '@Architecture/Domain';

/** Asks for one of the caller's links to be removed: a token with that subject proves nothing from then on. */
export class UnlinkSubjectCommandEvent extends CommandEvent<{ linkId: string }> {}
