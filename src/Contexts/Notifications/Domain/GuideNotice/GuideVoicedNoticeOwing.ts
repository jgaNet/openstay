import { IResult, Result } from '@Architecture/Domain';

import { GuideVoicedNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A guide told in full as Notifications reads it: the telling's id and the notice's body, before its language. */
export type GuideVoicedRequest = WithoutLanguage<GuideVoicedNoticeBody> & { id: string };

/**
 * The rule of the guide's voice notice (the guide-voice-ready storm, ADR 241): a guide whose every step was said owes the member who
 * wrote or revised it one notice, under the telling's id, which Trips gave it once, so a fact redelivered owes nothing new. It is told
 * in the member's language, in the inbox and on their devices, never by email, and no preference turns it off.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the fact already owes one.
 */
export class GuideVoicedNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(fact: GuideVoicedRequest): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(fact.id)) return Result.ok(null);

    const { id, ...body } = fact;
    const lang = await this.languages.languageOf(body.accountId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
