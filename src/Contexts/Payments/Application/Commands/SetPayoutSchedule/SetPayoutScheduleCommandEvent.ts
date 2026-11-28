import { CommandEvent } from '@Architecture/Domain';

/**
 * The signed-in host chooses how they are paid: `schedule` `daily` (per booking, the default) or `weekly`, on a `weekday` (monday to
 * sunday) that a weekly schedule names. The values are the domain's to refuse, so the request is accepted and its answer is the operation's
 * (ADR 49).
 */
export class SetPayoutScheduleCommandEvent extends CommandEvent<{ schedule: string; weekday: string | null }> {}
