import { IResult, Result } from '@Architecture/Domain';

import { OutsideCalendarNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** An outside calendar's health as Notifications reads it: the fact's id and the notice's body, before its language. */
export type OutsideCalendarRequest = WithoutLanguage<OutsideCalendarNoticeBody> & { id: string };

/**
 * The rule of the outside calendar notices (the calendar-sync-health storm): a calendar a listing follows that stopped answering owes the
 * listing's host one notice, and so does its first read after, once each, ever. The notice takes the fact's id, which Booking gave it once
 * per outage and once per end of one, so a fact redelivered or a restart owes nothing new. It is told in the host's language, as a calendar
 * conflict is (feature 97), and is not switched off by any preference.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the fact already owes one.
 */
export class OutsideCalendarNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(fact: OutsideCalendarRequest): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(fact.id)) return Result.ok(null);

    const { id, ...body } = fact;
    const lang = await this.languages.languageOf(body.hostId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
