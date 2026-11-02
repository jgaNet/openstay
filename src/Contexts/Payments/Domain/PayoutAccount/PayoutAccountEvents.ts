import { DomainEvent } from '@Architecture/Domain';

/** A host's payout account was opened with the provider, pending. */
export class PayoutAccountOpenedEvent extends DomainEvent<{
  payoutAccountId: string;
  hostId: string;
  providerAccountId: string;
}> {}

/** The provider said the account is enabled: the host can be paid. */
export class PayoutAccountEnabledEvent extends DomainEvent<{ payoutAccountId: string; hostId: string }> {}

/** The provider said the account is disabled: the host cannot be paid until the provider enables it again. */
export class PayoutAccountDisabledEvent extends DomainEvent<{ payoutAccountId: string; hostId: string }> {}
