import { DomainEvent } from '@Architecture/Domain';

/** A traveller's card check is under way at the provider: the card is verified on the page it named, never charged (the free-hosting storm). */
export class CardCheckStartedEvent extends DomainEvent<{
  cardCheckId: string;
  accountId: string;
  providerId: string;
}> {}

/** The provider verified the traveller's card, charging nothing: the traveller may ask for a free stay (the free-hosting storm). */
export class CardVerifiedEvent extends DomainEvent<{ cardCheckId: string; accountId: string; verifiedAt: string }> {}

/** The card check's page expired unverified: nothing was verified, and a new check may be started (the free-hosting storm). */
export class CardCheckEndedEvent extends DomainEvent<{ cardCheckId: string; accountId: string; reason: string }> {}
