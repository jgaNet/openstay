import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for every payout to be paused, for a reason of 1 to 500 characters (feature 100). Only an administrator pauses them, and pausing
 * while paused is refused. Whether the reason is allowed is the domain's to decide.
 */
export class PausePayoutsCommandEvent extends CommandEvent<{ reason: unknown }> {}
