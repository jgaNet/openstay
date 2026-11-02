import { CommandEvent } from '@Architecture/Domain';

/** A signed-in host asks for their payout account: opened with the provider, or the one already open. */
export class OpenPayoutAccountCommandEvent extends CommandEvent<undefined> {}
