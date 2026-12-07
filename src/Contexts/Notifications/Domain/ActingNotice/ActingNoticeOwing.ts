import { IResult, Result } from '@Architecture/Domain';

import { AdministratorActingNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** An acting notice, as Notifications reads its session: the session's id and the notice's body, before its language. */
export type AdministratorActingStart = WithoutLanguage<AdministratorActingNoticeBody> & { id: string };

/**
 * The rule of the acting notice (ADR 124): each start of an administrator acting on an account owes the account one notice, sent
 * at once whatever its preferences say, because it is the account's protection (request 75 does not reach it). The notice takes
 * the session's id, so a redelivered start, after a crash, finds its notice already made and owes nothing new: one email per start.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the start already owes one.
 */
export class ActingNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(start: AdministratorActingStart): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(start.id)) return Result.ok(null);

    const { id, ...body } = start;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
