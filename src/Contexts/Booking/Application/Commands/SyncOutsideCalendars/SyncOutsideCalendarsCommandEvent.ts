import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for every outside calendar a listing follows to be fetched, and its nights to follow it: the sweep sends it on a
 * timer, by nobody (feature 96). It names no one, and the time is the handler's, read when it runs.
 */
export class SyncOutsideCalendarsCommandEvent extends CommandEvent<Record<string, never>> {}
