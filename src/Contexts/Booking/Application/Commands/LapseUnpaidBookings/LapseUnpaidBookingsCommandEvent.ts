import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the confirmed bookings whose payment is past its deadline to lapse: the sweep sends it on a timer, by nobody. It
 * names no one, and the time is the handler's, read when it runs (ADR 34).
 */
export class LapseUnpaidBookingsCommandEvent extends CommandEvent<Record<string, never>> {}
