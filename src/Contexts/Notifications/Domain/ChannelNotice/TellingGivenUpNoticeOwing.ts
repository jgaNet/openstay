import { IResult, Result } from '@Architecture/Domain';

import { TellingGivenUpNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A telling given up as Notifications reads it: its id, derived from the booking's, the subject's and the account's, and its body. */
export type TellingGivenUpNotice = WithoutLanguage<TellingGivenUpNoticeBody> & { id: string };

/**
 * The rule of the notice of a telling given up (ADR 183): the owner and each manager of the establishment's organisation is told, once
 * per booking and subject given up, in their language, to tell the channel manager by hand. The id is derived from the connection's,
 * the booking's, the subject's and the account's, so a redelivered fact owes nothing new. It is not switched off by a preference: a room
 * may be sold twice without it.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when it is owed already.
 */
export class TellingGivenUpNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(owed: TellingGivenUpNotice): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(owed.id)) return Result.ok(null);

    const { id, ...body } = owed;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
