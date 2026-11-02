import { CommandEvent } from '@Architecture/Domain';

/** Asks for the caller's hold to end now, its nights free again. */
export class ReleaseHoldCommandEvent extends CommandEvent<{ holdId: string }> {}
