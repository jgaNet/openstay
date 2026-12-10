import { IResult, Result } from '@Architecture/Domain';

import { MonthlyDonationInterruptedNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A lapsed monthly donation as Notifications reads it: the monthly donation's id, and the notice's body. */
export type InterruptedMonthlyDonation = WithoutLanguage<MonthlyDonationInterruptedNoticeBody> & { id: string };

/**
 * The rule of the notice of a lapsed monthly donation (ADR 139): its donor is told once that the provider gave up and no month is
 * taken any more. The notice takes the monthly donation's id, so a redelivered fact owes nothing new. It is not switched off by any
 * preference: the donor did not ask for it to end.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the monthly donation already owes one.
 */
export class MonthlyDonationNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(interrupted: InterruptedMonthlyDonation): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(interrupted.id)) return Result.ok(null);

    const { id, ...body } = interrupted;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
