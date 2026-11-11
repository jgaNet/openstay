/** A notice about a stay, told to its host: a stay confirmed at once, or a request waiting for them. */
export interface BookingNoticeBody {
  kind: 'booking-confirmed' | 'booking-requested';
  hostId: string;
  bookingId: string;
}

/** A stay the platform cancelled, told to its traveller: the account is the traveller's, the booking is the stay. */
export interface BookingCancelledNoticeBody {
  kind: 'booking-cancelled';
  accountId: string;
  bookingId: string;
}

/** A notice about a message, told to one of the two parties of a conversation (the other side of the message). */
export interface MessageNoticeBody {
  kind: 'message';
  accountId: string;
  conversationId: string;
}

/**
 * What a notice says, fixed when it is made: every attempt to deliver it sends this body under the notice's own id, so the
 * service recognises a repeat. The kind names which fields the body has.
 */
export type NoticeBody = BookingNoticeBody | BookingCancelledNoticeBody | MessageNoticeBody;

export type NoticeKind = NoticeBody['kind'];

/** A notice as it is kept: its body, and only its acceptance changes. */
export type NoticeSnapshot = NoticeBody & {
  id: string;
  acceptedAt: string | null;
  version: number;
};
