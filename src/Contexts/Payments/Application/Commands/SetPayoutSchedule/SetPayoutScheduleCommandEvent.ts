import { CommandEvent } from '@Architecture/Domain';

/**
 * A signed-in host chooses when they are paid: `daily`, per booking, or `weekly`, once a week on the weekday named (feature 47). The
 * choice is the host's account's, so a host with no payout account is told so; a schedule the account refuses is the operation's error.
 */
export class SetPayoutScheduleCommandEvent extends CommandEvent<{ schedule: string; weekday?: string | null }> {}
