import { DomainEvent } from '@Architecture/Domain';

/** An account read its notifications up to a notice: that one and every one owed before it are no longer new. */
export class NotificationsReadEvent extends DomainEvent<{ accountId: string; upTo: string }> {}
