import { CommandEvent } from '@Architecture/Domain';

/** Asks for the outside calendars a listing follows to be these addresses, replacing the ones it had (feature 96). */
export class LinkOutsideCalendarsCommandEvent extends CommandEvent<{ listingId: string; urls: unknown }> {}
