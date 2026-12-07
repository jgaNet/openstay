import { IResult, Result } from '@Architecture/Domain';

import { SettingProposalNoticeBody, WithoutLanguage } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A decision on a proposed setting as Notifications reads it: the decision's id for the listing, and the notice's body. */
export type SettingProposalDecision = WithoutLanguage<SettingProposalNoticeBody> & { id: string };

/**
 * The rule of the notice of a decision on a proposed setting (ADR 124): a host who proposed a setting for a listing is told once what
 * an administrator decided on it. The notice takes the decision's id for that listing, so a redelivered decision owes nothing new.
 * It is not switched off by any preference: it answers what the host asked.
 *
 * Answers the notice it made owed, to be saved and announced by the caller, or null when the decision already owes one.
 */
export class SettingProposalNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async owe(decision: SettingProposalDecision): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(decision.id)) return Result.ok(null);

    const { id, ...body } = decision;
    const lang = await this.languages.languageOf(body.hostId);
    const notice = Notice.create({ id, ...body, lang });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
