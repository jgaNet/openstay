import { CommandEvent } from '@Architecture/Domain';

/** A host asks for their payout account with the provider: a new one, or the one already open. */
export class OpenPayoutAccountCommandEvent extends CommandEvent<Record<string, never>> {}
