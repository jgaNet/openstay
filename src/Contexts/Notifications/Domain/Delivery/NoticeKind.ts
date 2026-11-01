import { IResult, Result } from '@Architecture/Domain';

import { NoticeKindUnknown } from '@Contexts/Notifications/Domain/Delivery/DeliveryExceptions';

export const NOTICE_KINDS = ['booking-confirmed', 'booking-requested'] as const;

/** What a notice says: a booking was confirmed, or a request was made. */
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export function noticeKind(kind: string): IResult<NoticeKind> {
  const known = NOTICE_KINDS.find(candidate => candidate === kind);
  return known ? Result.ok(known) : Result.fail(new NoticeKindUnknown({ kind }));
}
