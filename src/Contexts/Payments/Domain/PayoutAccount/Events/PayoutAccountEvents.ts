import { DomainEvent } from '@Architecture/Domain';

/** The facts of one payout account, as every event of it names them. */
export interface PayoutAccountFacts {
  payoutAccountId: string;
  hostId: string;
  providerAccountId: string;
}

/** A host's account was opened with the provider: it is pending until the provider says otherwise. */
export class PayoutAccountOpenedEvent extends DomainEvent<PayoutAccountFacts> {}

/** The provider said the account is enabled: the host can be paid. */
export class PayoutAccountEnabledEvent extends DomainEvent<PayoutAccountFacts> {}

/** The provider said the account is disabled: the host cannot be paid. */
export class PayoutAccountDisabledEvent extends DomainEvent<PayoutAccountFacts> {}

/** The host chose how they are paid: per booking (`daily`), or once a week on `weekday` (`weekly`; null for daily). */
export class PayoutScheduleSetEvent extends DomainEvent<
  PayoutAccountFacts & { schedule: 'daily' | 'weekly'; weekday: string | null }
> {}
