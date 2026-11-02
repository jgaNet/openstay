import { CommandEvent } from '@Architecture/Domain';

/**
 * What the provider told about a payout, by a webhook whose signature held: its event as it came. The command is
 * ApplyProviderPayoutEvent; the class says "Event" twice for the same reason as ApplyProviderEventEventCommandEvent.
 */
export class ApplyProviderPayoutEventEventCommandEvent extends CommandEvent<{
  id: unknown;
  type: unknown;
  created: unknown;
  data: unknown;
}> {}
