import { DomainEvent } from '@Architecture/Domain';

/** A host is owed a notice, its body fixed now: it is sent until the service accepts it (storm notify-the-host). */
export class NoticeOwedEvent extends DomainEvent<{
  deliveryId: string;
  kind: string;
  hostId: string;
  bookingId: string;
  owedAt: string;
}> {}

/** The outside service accepted the notice with a 2xx: it is never sent again. */
export class NoticeAcceptedEvent extends DomainEvent<{
  deliveryId: string;
  bookingId: string;
  attempts: number;
  acceptedAt: string;
}> {}
