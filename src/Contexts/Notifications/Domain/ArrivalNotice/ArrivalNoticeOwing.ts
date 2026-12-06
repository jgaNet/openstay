import { IResult, Result } from '@Architecture/Domain';

import {
  ArrivalInstructionsNoticeBody,
  StayPaidNoticeBody,
  StayPaymentConfirmedNoticeBody,
  WithoutLanguage,
} from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/**
 * The rule of the notices of a paid stay (ADR 118, ADR 121): its host is told once that a card payment is received, its traveller once
 * that it is confirmed, and its traveller is sent
 * the arrival instructions once, the day before the check-in. A fact heard again (a redelivered event, a restart) owes nothing new.
 * Neither is switched off by a preference: the first is what the host's money waits on, the second what the traveller needs to get in.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the booking already owes one of that kind.
 */
export class ArrivalNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(
    owed: WithoutLanguage<StayPaidNoticeBody | StayPaymentConfirmedNoticeBody | ArrivalInstructionsNoticeBody>,
  ): Promise<IResult<Notice | null>> {
    if (await this.notices.existsForBooking(owed.bookingId, owed.kind)) return Result.ok(null);

    const recipient = owed.kind === 'stay-paid' ? owed.hostId : owed.accountId;
    const lang = await this.languages.languageOf(recipient);
    const notice = Notice.create({ ...owed, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
