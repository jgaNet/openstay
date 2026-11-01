/** A new booking, told to its host: a stay confirmed at once, or a request waiting for the host's decision. */
export const NOTICE_KINDS = ['booking-confirmed', 'booking-requested'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

/** What is sent to the notification service: the notice's own id, what it is about, and whom it is for. */
export interface NoticeBody {
  readonly id: string;
  readonly kind: NoticeKind;
  readonly hostId: string;
  readonly bookingId: string;
}
