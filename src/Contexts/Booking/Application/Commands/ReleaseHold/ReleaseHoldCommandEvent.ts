import { CommandEvent } from '@Architecture/Domain';

export interface ReleaseHoldPayload {
  holdId: string;
}

/** The traveller who holds nights gives the hold up, and its nights are free at once (ADR 24). */
export class ReleaseHoldCommandEvent extends CommandEvent<ReleaseHoldPayload> {}
