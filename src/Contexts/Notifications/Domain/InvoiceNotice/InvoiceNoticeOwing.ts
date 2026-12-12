import { IResult, Result } from '@Architecture/Domain';

import {
  InvoiceAwaitingHostNoticeBody,
  InvoiceIssuedNoticeBody,
  WithoutLanguage,
} from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** An invoice's notice as Notifications reads it: its id, derived from the invoice's, and its body. */
export type InvoiceNotice = (
  WithoutLanguage<InvoiceAwaitingHostNoticeBody> | WithoutLanguage<InvoiceIssuedNoticeBody>
) & { id: string };

/**
 * The rule of the notices of an invoice (ADR 149): the host is told once that an invoice waits for their invoicing details, and the
 * traveller once that it was issued. Each notice takes an id derived from the invoice's, so a redelivered fact owes nothing new. Neither
 * is switched off by a preference: the invoice is owed to the traveller.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the invoice already owes it.
 */
export class InvoiceNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(owed: InvoiceNotice): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(owed.id)) return Result.ok(null);

    const { id, ...body } = owed;
    const recipient = body.kind === 'invoice-awaiting-host' ? body.hostId : body.accountId;
    const lang = await this.languages.languageOf(recipient);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
