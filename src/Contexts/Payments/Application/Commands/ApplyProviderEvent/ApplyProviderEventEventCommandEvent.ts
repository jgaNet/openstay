import { CommandEvent } from '@Architecture/Domain';

/** What the provider told by webhook, once the transport has checked its signature: its id, its type, when, and its data. */
export interface ApplyProviderEventPayload {
  id: string;
  type: string;
  created: number;
  data: Record<string, unknown>;
}

/**
 * (The class is named so that the command's public name, ApplyProviderEvent, survives the tool that strips a trailing Event.)
 * The provider says what happened. Anyone may send it; the signature, checked by the transport, decides. */
export class ApplyProviderEventEventCommandEvent extends CommandEvent<ApplyProviderEventPayload> {}
