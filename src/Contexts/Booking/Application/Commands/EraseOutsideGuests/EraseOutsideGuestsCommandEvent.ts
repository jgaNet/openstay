import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the guests' names of the stays taken elsewhere that ended three years ago to be erased: the sweep sends it on a timer, by
 * nobody (the outside-stays storm). It names no one, and the time is the handler's, read when it runs.
 */
export class EraseOutsideGuestsCommandEvent extends CommandEvent<Record<string, never>> {}
