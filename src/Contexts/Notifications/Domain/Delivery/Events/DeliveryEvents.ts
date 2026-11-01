import { DomainEvent } from '@Architecture/Domain';

/** The facts of one notice: its own id, what it says, whom it is for and the booking it is about. */
export interface NoticeFacts {
  noticeId: string;
  kind: string;
  hostId: string;
  bookingId: string;
}

/** A notice is owed to a host: its body is fixed, and it stays owed until the outside service accepts it. */
export class NoticeOwedEvent extends DomainEvent<NoticeFacts> {}

/** The outside service accepted the notice with a 2xx: nothing more is owed for it. */
export class NoticeAcceptedEvent extends DomainEvent<NoticeFacts> {}
