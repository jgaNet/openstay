import { CommandEvent } from '@Architecture/Domain';

/** Asks for the signed-in host's payout account to be opened with the provider, or given back if it is open already. */
export class OpenPayoutAccountCommandEvent extends CommandEvent<Record<string, never>> {}
