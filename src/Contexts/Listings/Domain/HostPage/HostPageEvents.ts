import { DomainEvent } from '@Architecture/Domain';

/** An account or an organisation opened its page, under a name it chose (the direct-channel storm). */
export class HostPageOpenedEvent extends DomainEvent<{
  pageId: string;
  ownerKind: 'account' | 'organisation';
  ownerId: string;
  name: string;
}> {}

/** A page took another name; the old one is free at once, and nothing redirects from it. */
export class HostPageRenamedEvent extends DomainEvent<{ pageId: string; from: string; to: string }> {}

/** The owner of a page picked the listings it shows, in the order given. */
export class HostPageListingsPickedEvent extends DomainEvent<{ pageId: string; listingIds: string[] }> {}
