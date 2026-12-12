import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * The provider could not hold an event venue's deposit on the traveller's card (the event-venues storm): Notifications tells the
 * traveller, who may have another card verified and ask again, and the host, who may cancel or keep the event without a deposit.
 * `depositId` is the id the deposit was born with in Payments; `amount` is in the minor unit of `currency`. Delivery is at least once:
 * each side is told once per failed hold, by `depositId` and `attempt`.
 */
export interface DepositHoldFailedPayload {
  depositId: string;
  bookingId: string;
  travellerId: string;
  hostId: string;
  amount: number;
  currency: string;
  reason: string;
  /** Which hold of the deposit failed, from 1: a hold asked again that fails is told again. */
  attempt: number;
}

export class DepositHoldFailedIntegrationEvent extends IntegrationEvent<DepositHoldFailedPayload> {}

/**
 * An administrator decided a host's damage claim against an event venue's deposit (the event-venues storm): Payments takes `amount` from
 * the deposit held, in its currency's minor unit, and pays it to the host; 0 lets all of it go. `claimId` is the claim's id, born in
 * Support, under which Payments takes it once, however often it hears it.
 */
export interface DepositCaptureDecidedPayload {
  claimId: string;
  bookingId: string;
  amount: number;
  at: string;
}

export class DepositCaptureDecidedIntegrationEvent extends IntegrationEvent<DepositCaptureDecidedPayload> {}
