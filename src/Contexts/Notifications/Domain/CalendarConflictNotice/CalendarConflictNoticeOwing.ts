import { IResult, Result } from '@Architecture/Domain';

import { CalendarConflictNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A calendar conflict as Notifications reads it: the conflict's id and the notice's body, before its language. */
export type CalendarConflictRequest = WithoutLanguage<CalendarConflictNoticeBody> & { id: string };

/**
 * The rule of the calendar conflict notice (feature 97): an imported event that shares nights with a confirmed booking owes the
 * listing's host one notice, once per event and booking, ever. The notice takes the conflict's id, which Booking keeps for its
 * calendar, its event and its booking, so a conflict that leaves the booking's nights and comes back, a sweep that repeats it, or a
 * restart owes nothing new. Two events on one booking are two conflicts and owe two notices. It is not switched off by any preference.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the conflict already owes one.
 */
export class CalendarConflictNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(conflict: CalendarConflictRequest): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(conflict.id)) return Result.ok(null);

    const { id, ...body } = conflict;
    const lang = await this.languages.languageOf(body.hostId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
