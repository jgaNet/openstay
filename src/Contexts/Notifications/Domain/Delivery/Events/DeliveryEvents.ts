import { DomainEvent } from '@Architecture/Domain';
import { NoticeKind } from '@Contexts/Notifications/Domain/Delivery/Notice';

/** A notice became owed: its body is fixed from now on, and it is sent until the service accepts it (ADR 11). */
export interface NoticeOwedPayload {
  noticeId: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
}

export class NoticeOwedEvent extends DomainEvent<NoticeOwedPayload> {}

/** The outside service accepted a notice with a 2xx: it is not sent again (ADR 11). */
export interface NoticeAcceptedPayload extends NoticeOwedPayload {
  attempts: number;
  at: string;
}

export class NoticeAcceptedEvent extends DomainEvent<NoticeAcceptedPayload> {}
