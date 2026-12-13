import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the arrivals nobody confirmed 24 hours after their time to be presumed: the sweep sends it on a timer, by nobody. It
 * names no one, and the time is the handler's, read from Port Ouvert's clock when it runs.
 */
export class PresumeArrivalsCommandEvent extends CommandEvent<Record<string, never>> {}
