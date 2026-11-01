import { IResult, Result } from '@Architecture/Domain';

import { NoticeKind } from './DTOs';
import { Notice } from './Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';

/**
 * The rule that a booking owes its host one notice, and no more: a fact about the same booking that arrives again
 * (a redelivered event, a restart) owes nothing new. It is a fact about the collection of notices, so it is a domain
 * service and not a behaviour of one notice.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the booking already owes one.
 */
export class NoticeOwing {
  constructor(private readonly notices: INoticeRepository) {}

  async owe(owed: { kind: NoticeKind; hostId: string; bookingId: string }): Promise<IResult<Notice | null>> {
    if (await this.notices.existsForBooking(owed.bookingId)) return Result.ok(null);

    const notice = Notice.create(owed);
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
