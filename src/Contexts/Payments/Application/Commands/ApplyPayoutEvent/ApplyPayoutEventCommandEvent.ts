import { CommandEvent } from '@Architecture/Domain';

/** What the provider told by webhook about a payout, once the transport has checked its signature: its id, its type, when, and its data. */
export interface ApplyPayoutEventPayload {
  id: string;
  type: string;
  created: number;
  data: Record<string, unknown>;
}

/**
 * (The class is named so that the command's public name, ApplyPayoutEvent, survives the tool that strips a trailing Event.)
 * The provider says a payout was paid or failed (ADR 37). Anyone may send it; the signature, checked by the transport, decides. */
export class ApplyPayoutEventCommandEvent extends CommandEvent<ApplyPayoutEventPayload> {}
