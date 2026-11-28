import { IResult, Result } from '@Architecture/Domain';

import { EmailVerificationNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** An email verification notice, as Notifications reads its request: the request's id and the code's body, before its language. */
export type EmailVerificationRequest = WithoutLanguage<EmailVerificationNoticeBody> & { id: string };

/**
 * The rule of the email verification notice: a request for a code owes its account one notice, sent at once whatever the
 * account's preferences say, because it is a security notice (request 75 does not reach it). The notice takes the request's id,
 * so a redelivered request, after a crash, finds its notice already made and owes nothing new: the code the service receives is
 * the one the account was answered.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the request already owes one.
 */
export class EmailVerificationNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(request: EmailVerificationRequest): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(request.id)) return Result.ok(null);

    const { id, ...body } = request;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
