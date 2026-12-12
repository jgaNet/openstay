import { CommandEvent } from '@Architecture/Domain';

export interface OpenDamageClaimPayload {
  bookingId: string;
  amount: number;
  description: string;
}

/**
 * The host side of an event venue claims a damage against the deposit the booking holds: an amount in the minor unit of the booking's
 * currency and a description of the damage (the event-venues storm).
 */
export class OpenDamageClaimCommandEvent extends CommandEvent<OpenDamageClaimPayload> {}
