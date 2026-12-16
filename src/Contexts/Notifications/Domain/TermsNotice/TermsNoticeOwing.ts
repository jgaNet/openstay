import { IResult, Result } from '@Architecture/Domain';

import { TermsAnnouncedNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A version of the terms announced to an account, as Notifications reads Accounts' fact: the notice's id and its body. */
export type TermsNotice = WithoutLanguage<TermsAnnouncedNoticeBody> & { id: string };

/**
 * The rule of the notice of new terms (terms, article 4.2): a version announced before it takes effect owes each account it is
 * announced to one notice, in the app and by email, in the account's language. The notice takes an id derived from the version's and
 * the account's, so a redelivered fact finds its notice already made and owes nothing new. It is not switched off by a preference.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when it is owed already.
 */
export class TermsNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(owed: TermsNotice): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(owed.id)) return Result.ok(null);

    const { id, ...body } = owed;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
