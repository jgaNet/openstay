import { CommandEvent } from '@Architecture/Domain';

/**
 * Pays the hosts what their stays earned: the sweep sends it on a timer, by nobody, and it names no one (ADR 37). A paid booking whose
 * stay has begun is owed to its host once; the provider is asked for each payout owed to a host whose account is enabled.
 */
export class RequestOwedPayoutsCommandEvent extends CommandEvent<Record<string, never>> {}
