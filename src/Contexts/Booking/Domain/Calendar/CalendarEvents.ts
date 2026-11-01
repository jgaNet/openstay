import { DomainEvent } from '@Architecture/Domain';

/**
 * A host blocked a range of nights. Asked for a range in which some nights were already blocked, it records this
 * fact only when at least one night changed: `from` and `to` are the range the host asked for.
 */
export class NightsBlockedEvent extends DomainEvent<{ listingId: string; from: string; to: string }> {}

/** A host freed a range of nights; recorded only when at least one blocked night in it was freed. */
export class NightsUnblockedEvent extends DomainEvent<{ listingId: string; from: string; to: string }> {}
