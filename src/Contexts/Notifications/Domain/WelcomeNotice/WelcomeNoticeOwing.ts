import { IResult, Result } from '@Architecture/Domain';

import { WelcomeNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** The welcome stamp, as Notifications reads Accounts' fact: the stamping's id and the notice's body, before its language. */
export type WelcomeNoticeFact = WithoutLanguage<WelcomeNoticeBody> & { id: string };

/**
 * The rule of the welcome email (ADR 145): a welcome stamp owes its account one email, sent at once in the account's language. The
 * notice takes the stamping's id, so a redelivered fact, after a crash, finds its notice already made and owes nothing new.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the fact already owes one.
 */
export class WelcomeNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(fact: WelcomeNoticeFact): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(fact.id)) return Result.ok(null);

    const { id, ...body } = fact;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
