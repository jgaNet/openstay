import { DomainEvent } from '@Architecture/Domain';

/** A booking's host is to be paid: the payout is asked of the provider, and held pending until the provider says it is paid (ADR 37). */
export interface PayoutRequestedPayload {
  payoutId: string;
  bookingId: string;
  hostId: string;
  amount: number;
}

export class PayoutRequestedEvent extends DomainEvent<PayoutRequestedPayload> {}

/** The provider said the payout was paid to the host's account: the host has the money (ADR 37). */
export interface PayoutPaidPayload {
  payoutId: string;
  bookingId: string;
  hostId: string;
  amount: number;
}

export class PayoutPaidEvent extends DomainEvent<PayoutPaidPayload> {}
