import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks the provider for the refunds that are owed and not yet asked for: the sweep sends it on a timer, by nobody. It names no one
 * (ADR 34).
 */
export class RequestOwedRefundsCommandEvent extends CommandEvent<Record<string, never>> {}
