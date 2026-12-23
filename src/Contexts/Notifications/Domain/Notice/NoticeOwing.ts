import { IResult, Result } from '@Architecture/Domain';

import {
  BookingCancelledNoticeBody,
  BookingLapsedNoticeBody,
  BookingNoticeBody,
  BookingWithdrawnNoticeBody,
  HostBookingCancelledNoticeBody,
  PaymentReminderNoticeBody,
  RequestOutcomeNoticeBody,
  WithoutLanguage,
} from './DTOs';
import { Notice } from './Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { INoticePreferencesRepository } from '@Contexts/Notifications/Domain/Preferences/Ports/INoticePreferencesRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/**
 * The rule that a booking owes one notice per kind of fact about it, and no more: a stay owes its host one notice (confirmed
 * or requested), and a cancellation, or what became of a request, owes its traveller one; a cancellation its host did not make owes the host one, a request its traveller withdrew owes its host one, a lapse owes its host one and a reminder to pay its traveller one; a fact about the same booking that arrives again (a redelivered
 * event, a restart) owes nothing new. A kind its account has turned off owes nothing at all (request 75). It is a fact about the
 * collection of notices, so it is a domain service and not a behaviour of one notice.
 *
 * The notice is made in the language its recipient reads in, asked once the rules have said it is owed (feature 86): a notice
 * not owed asks for nothing.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the booking already owes one of that kind
 * or the account has turned that kind off.
 */
export class NoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly preferences: INoticePreferencesRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(
    owed: WithoutLanguage<
      | BookingNoticeBody
      | BookingLapsedNoticeBody
      | BookingCancelledNoticeBody
      | HostBookingCancelledNoticeBody
      | BookingWithdrawnNoticeBody
      | RequestOutcomeNoticeBody
      | PaymentReminderNoticeBody
    >,
  ): Promise<IResult<Notice | null>> {
    const recipient = 'accountId' in owed ? owed.accountId : owed.hostId;
    const preferences = (await this.preferences.findByAccount(recipient)) ?? NoticePreferences.defaultsFor(recipient);
    if (!preferences.allows(owed.kind)) return Result.ok(null);

    if (await this.notices.existsForBooking(owed.bookingId, owed.kind)) return Result.ok(null);

    const lang = await this.languages.languageOf(recipient);
    const notice = Notice.create({ ...owed, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
