import { IResult, Result } from '@Architecture/Domain';

import { BankDetailsChangedNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A change of IBAN, as Notifications reads Payments' fact: the change's id and the notice's body, before its language. */
export type BankDetailsNoticeFact = WithoutLanguage<BankDetailsChangedNoticeBody> & { id: string };

/**
 * The rule of the bank details notice (ADR 156): every change of the IBAN a host is paid on directly owes the host one notice, sent at
 * once whatever their preferences say, because it is a security notice, as a changed password is (ADR 128): a change they did not make
 * sends travellers' money elsewhere. The notice takes the change's id, so a redelivered fact finds its notice already made and owes
 * nothing new.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the fact already owes one.
 */
export class BankDetailsNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(fact: BankDetailsNoticeFact): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(fact.id)) return Result.ok(null);

    const { id, ...body } = fact;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
