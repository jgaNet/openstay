/** The two facts a host is told of: a stay confirmed at once, and a request waiting for them. */
export type NoticeKind = 'booking-confirmed' | 'booking-requested';

/** A notice as it is kept: its body (kind, host, booking) is fixed when it is made; only its acceptance changes. */
export interface NoticeSnapshot {
  id: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
  acceptedAt: string | null;
  version: number;
}
