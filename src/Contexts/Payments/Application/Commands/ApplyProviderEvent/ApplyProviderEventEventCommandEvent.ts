import { CommandEvent } from '@Architecture/Domain';

/** One event the provider sent, as its signature let it through: `data` is the object the event is about. */
export interface ProviderEvent {
  id: string;
  type: string;
  created: number;
  data: Record<string, unknown>;
}

/** Applies one webhook of the provider. Anyone may send it: the signature is what decides (docs/adr/0031). */
export class ApplyProviderEventEventCommandEvent extends CommandEvent<ProviderEvent> {}
