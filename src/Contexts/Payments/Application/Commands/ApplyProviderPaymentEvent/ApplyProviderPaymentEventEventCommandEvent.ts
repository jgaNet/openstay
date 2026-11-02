import { CommandEvent } from '@Architecture/Domain';

/**
 * What the provider told about a payment, by a webhook whose signature held: its event as it came. The command is
 * ApplyProviderPaymentEvent; the class says "Event" twice for the same reason as ApplyProviderEventEventCommandEvent.
 */
export class ApplyProviderPaymentEventEventCommandEvent extends CommandEvent<{
  id: unknown;
  type: unknown;
  created: unknown;
  data: unknown;
}> {}
