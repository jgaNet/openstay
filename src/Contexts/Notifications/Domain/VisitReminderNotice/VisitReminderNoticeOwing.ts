import { IResult, Result } from '@Architecture/Domain';

import { VisitReminderNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A reminder fallen due as Notifications reads it: the telling's id and the notice's body, before its language. */
export type VisitReminderRequest = WithoutLanguage<VisitReminderNoticeBody> & { id: string };

/**
 * The rule of the reminder before a visit (the storm visit-reminder-push): a reminder fallen due owes its member one notice, under the
 * telling's id, which Trips gave it once, so a fact redelivered owes nothing new. It is told in the member's language, on their devices
 * only: never by email, never in the inbox, and no preference turns it off, since the member asked for it visit by visit.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the fact already owes one.
 */
export class VisitReminderNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(fact: VisitReminderRequest): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(fact.id)) return Result.ok(null);

    const { id, ...body } = fact;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
