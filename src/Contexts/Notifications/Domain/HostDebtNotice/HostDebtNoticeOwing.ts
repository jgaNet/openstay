import { IResult, Result } from '@Architecture/Domain';

import { HostDebtIncurredNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A host's debt, as Notifications reads Payments' fact: the notice's id, from the debt's movement, and its body before its language. */
export type HostDebtNoticeFact = WithoutLanguage<HostDebtIncurredNoticeBody> & { id: string };

/**
 * The rule of the notice of a host's debt (ADR 161): a refund made after a host was paid out, which their next payouts repay, owes the host
 * one notice, sent whatever their preferences say, since it explains money they will not receive. The notice takes an id derived from the
 * debt's movement, so a redelivered fact finds its notice already made and owes nothing new.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the fact already owes one.
 */
export class HostDebtNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(fact: HostDebtNoticeFact): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(fact.id)) return Result.ok(null);

    const { id, ...body } = fact;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
