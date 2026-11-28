import { CommandEvent } from '@Architecture/Domain';

export interface OpenClaimPayload {
  bookingId: string;
  amount: number;
  description: string;
}

/** An account opens a claim on a booking's stay: an amount in cents and a description of what went wrong. */
export class OpenClaimCommandEvent extends CommandEvent<OpenClaimPayload> {}
