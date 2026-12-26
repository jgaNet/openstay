import { IResult, Result } from '@Architecture/Domain';

import {
  EmailChangedNoticeBody,
  PasswordChangedNoticeBody,
  PasswordResetNoticeBody,
  TripInvitationNoticeBody,
  WithoutLanguage,
} from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/**
 * A password notice, the notice of a changed email (ADR 155), or of an invitation to a trip with its temporary password (ADR 237), as Notifications reads Accounts' fact: the fact's id and the notice's
 * body, before its language.
 */
export type PasswordNoticeFact = (
  | WithoutLanguage<PasswordResetNoticeBody>
  | WithoutLanguage<PasswordChangedNoticeBody>
  | WithoutLanguage<EmailChangedNoticeBody>
  | WithoutLanguage<TripInvitationNoticeBody>
) & { id: string };

/**
 * The rule of the password notices (ADR 128): a link asked for, a password changed through one, an email changed (ADR 155) and an invitation to a trip (ADR 237), each owe the account one
 * notice, sent at once whatever its preferences say, because they are security notices (request 75 does not reach them). The
 * notice takes the fact's id, so a redelivered fact, after a crash, finds its notice already made and owes nothing new.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the fact already owes one.
 */
export class PasswordNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(fact: PasswordNoticeFact): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(fact.id)) return Result.ok(null);

    const { id, ...body } = fact;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
