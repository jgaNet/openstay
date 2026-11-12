import { IResult, Result } from '@Architecture/Domain';

import { BookingCancelledNoticeBody, BookingNoticeBody } from './DTOs';
import { Notice } from './Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { INoticePreferencesRepository } from '@Contexts/Notifications/Domain/Preferences/Ports/INoticePreferencesRepository';

/**
 * The rule that a booking owes one notice per kind of fact about it, and no more: a stay owes its host one notice (confirmed
 * or requested), and a cancellation owes its traveller one; a fact about the same booking that arrives again (a redelivered
 * event, a restart) owes nothing new. A kind its account has turned off owes nothing at all (request 75). It is a fact about the
 * collection of notices, so it is a domain service and not a behaviour of one notice.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the booking already owes one of that kind
 * or the account has turned that kind off.
 */
export class NoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly preferences: INoticePreferencesRepository,
  ) {}

  async owe(owed: BookingNoticeBody | BookingCancelledNoticeBody): Promise<IResult<Notice | null>> {
    const recipient = owed.kind === 'booking-cancelled' ? owed.accountId : owed.hostId;
    const preferences = (await this.preferences.findByAccount(recipient)) ?? NoticePreferences.defaultsFor(recipient);
    if (!preferences.allows(owed.kind)) return Result.ok(null);

    if (await this.notices.existsForBooking(owed.bookingId, owed.kind)) return Result.ok(null);

    const notice = Notice.create(owed);
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
