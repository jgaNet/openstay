import { IResult, Result } from '@Architecture/Domain';

import { DepositHoldFailedNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A deposit's notice as Notifications reads it: its id, derived from the deposit's and the hold's, and its body. */
export type DepositNotice = WithoutLanguage<DepositHoldFailedNoticeBody> & { id: string };

/**
 * The rule of the notices of a deposit (the event-venues storm): when the provider could not hold it, the traveller is told, to have
 * another card verified and ask again, and the host, to cancel or keep the event without it; once each per failed hold. Each notice takes
 * an id derived from the deposit's and the attempt, so a redelivered fact owes nothing new. It is not switched off by a preference: the
 * event depends on it.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when it is owed already.
 */
export class DepositNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(owed: DepositNotice): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(owed.id)) return Result.ok(null);

    const { id, ...body } = owed;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
