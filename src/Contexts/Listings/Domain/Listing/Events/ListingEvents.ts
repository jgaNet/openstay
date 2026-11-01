import { DomainEvent } from '@Architecture/Domain';

/** A host drafted a listing: the fact, with the minimum a subscriber needs to know whom it concerns. */
export class ListingDraftedEvent extends DomainEvent<{ listingId: string; hostId: string }> {}
/** A host replaced the description of a listing. */
export class ListingDescribedEvent extends DomainEvent<{ listingId: string; hostId: string }> {}
/** A listing was published: again, when it comes back from a suspension. */
export class ListingPublishedEvent extends DomainEvent<{ listingId: string; hostId: string }> {}
/** A published listing was suspended: nobody books it until it is published again. */
export class ListingSuspendedEvent extends DomainEvent<{ listingId: string; hostId: string }> {}
/** A listing was archived, from any state: it changes no more. */
export class ListingArchivedEvent extends DomainEvent<{ listingId: string; hostId: string }> {}
