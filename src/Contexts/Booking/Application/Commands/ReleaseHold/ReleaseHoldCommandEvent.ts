import { CommandEvent } from '@Architecture/Domain';

/** The traveller releases a hold of theirs while it runs; its nights are free at once. */
export class ReleaseHoldCommandEvent extends CommandEvent<{ id: string }> {}
