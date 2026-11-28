import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the requests whose time has passed to be expired: the sweep sends it on a timer, by nobody. It names no one,
 * and the time is the handler's, read when it runs.
 */
export class ExpireBookingRequestsCommandEvent extends CommandEvent<Record<string, never>> {}
