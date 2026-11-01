/** What a notice tells its host: a booking confirmed at once, or a request waiting for them (ADR 11). */
export type NoticeKind = 'booking-confirmed' | 'booking-requested';

/**
 * One notice owed to one host, as the outside service receives it. Its body is fixed when it is owed, and the id is the notice's
 * own: the service recognises a notice by it, so a notice sent again after a crash is the same notice to the service (ADR 11).
 */
export interface Notice {
  id: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
}

export const NOTICE_KINDS: readonly NoticeKind[] = ['booking-confirmed', 'booking-requested'];
