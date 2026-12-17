import { IResult, Result } from '@Architecture/Domain';

import {
  AccountSuspensionNoticeBody,
  ListingReinstatedNoticeBody,
  ModerationDecidedNoticeBody,
  ModerationSubject,
  NoticeBody,
  NoticeFacts,
  WithoutLanguage,
} from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';
import { IRecipientLanguages } from '@Contexts/Notifications/Domain/Notice/Ports/IRecipientLanguages';

/** A decision on a report as Notifications reads Moderation's fact (ADR 154). */
export interface ModerationDecision {
  reportId: string;
  subject: ModerationSubject;
  subjectId: string;
  outcome: ModerationDecidedNoticeBody['outcome'];
  ownerId: string | null;
  reporterIds: string[];
  note: string;
  appealUntil: string | null;
}

/** A suspension, a reinstatement of an account, or a reinstatement of a listing, with the notice's id. */
export type SuspensionNotice = (
  WithoutLanguage<AccountSuspensionNoticeBody> | WithoutLanguage<ListingReinstatedNoticeBody>
) & {
  id: string;
};

/**
 * The rules of the notices a moderation decision owes the people it concerns (ADR 154, DSA art. 16, 17 and 20), and of those a
 * suspension or a reinstatement owes its holder (P2B art. 4):
 *
 * - each reporter is told the outcome, without the administrator's note; a reporter who is the subject's owner is told as its owner
 *   only;
 * - the owner of an upheld subject is told what was taken away, the note as the statement of reasons, and until when to appeal; the
 *   owner of an appealed one is told the answer, with its note; the owner of a dismissed subject is told nothing;
 * - the holder of a suspended or reinstated account, and the host of a reinstated listing, are told with the reason or the note.
 *
 * Each notice takes an id derived from the decision's and the person's, so a redelivered fact finds its notice made already and owes
 * nothing new. None is switched off by a preference: the law owes them. Answers the notices it made owed, to be announced by the caller.
 */
export class ModerationNoticeOwing {
  constructor(
    private readonly notices: INoticeRepository,
    private readonly languages: IRecipientLanguages,
  ) {}

  async oweDecision(decision: ModerationDecision): Promise<IResult<Notice[]>> {
    const { ownerId, reporterIds, ...about } = decision;
    const owed: (WithoutLanguage<ModerationDecidedNoticeBody> & { id: string })[] = [];
    const told = (role: 'reporter' | 'owner', accountId: string) => ({
      id: `moderation-${about.reportId}-${about.outcome}-${accountId}`,
      kind: 'moderation-decided' as const,
      accountId,
      role,
      reportId: about.reportId,
      subject: about.subject,
      subjectId: about.subjectId,
      outcome: about.outcome,
      note: role === 'owner' ? about.note : null,
      appealUntil: role === 'owner' && about.outcome === 'upheld' ? about.appealUntil : null,
    });

    for (const reporterId of new Set(reporterIds)) {
      if (reporterId !== ownerId) owed.push(told('reporter', reporterId));
    }
    if (ownerId !== null && about.outcome !== 'dismissed') owed.push(told('owner', ownerId));

    const made: Notice[] = [];
    for (const each of owed) {
      const notice = await this.#owe(each, each.accountId);
      if (notice.isFailure()) return Result.fail(notice.error);
      if (notice.data) made.push(notice.data);
    }
    return Result.ok(made);
  }

  async oweSuspension(owed: SuspensionNotice): Promise<IResult<Notice | null>> {
    return this.#owe(owed, owed.kind === 'listing-reinstated' ? owed.hostId : owed.accountId);
  }

  async #owe(owed: NoticeFacts & { id: string }, recipient: string): Promise<IResult<Notice | null>> {
    if (await this.notices.findById(owed.id)) return Result.ok(null);

    const { id, ...body } = owed;
    const lang = await this.languages.languageOf(recipient);
    const notice = Notice.create({ id, ...body, lang } as NoticeBody & { id: string });
    const saved = await this.notices.save(notice);
    if (saved.isFailure()) return saved;
    return Result.ok(notice);
  }
}
