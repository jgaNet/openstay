import { DomainEvent } from '@Architecture/Domain';

import { NoticeKind } from './DTOs';

/** A notice is owed to a host about a booking. Its body is fixed here, and it stays owed until the service accepts it. */
export class NoticeOwedEvent extends DomainEvent<{
  noticeId: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
}> {}

/** The outside service accepted the notice with a 2xx: it is not sent again. */
export class NoticeAcceptedEvent extends DomainEvent<{ noticeId: string; bookingId: string }> {}
