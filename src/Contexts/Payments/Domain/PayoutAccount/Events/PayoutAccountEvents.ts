import { DomainEvent } from '@Architecture/Domain';

/** A host's account was opened with the provider. */
export interface PayoutAccountOpenedPayload {
  hostId: string;
  providerAccountId: string;
}

export class PayoutAccountOpenedEvent extends DomainEvent<PayoutAccountOpenedPayload> {}

/** The provider said a host's account is enabled: the host can be paid. */
export interface PayoutAccountStatusPayload {
  hostId: string;
  providerAccountId: string;
}

export class PayoutAccountEnabledEvent extends DomainEvent<PayoutAccountStatusPayload> {}

/** The provider said a host's account is disabled. */
export class PayoutAccountDisabledEvent extends DomainEvent<PayoutAccountStatusPayload> {}

/** A host chose when they are paid: per booking, or once a week on a weekday (feature 47). `weekday` is null for a daily schedule. */
export interface PayoutScheduleSetPayload {
  hostId: string;
  schedule: string;
  weekday: string | null;
}

export class PayoutScheduleSetEvent extends DomainEvent<PayoutScheduleSetPayload> {}
