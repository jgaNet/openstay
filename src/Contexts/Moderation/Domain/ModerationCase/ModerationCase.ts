import { AggregateRoot, Id, IResult, NotFoundException, Result } from '@Architecture/Domain';

import {
  AnswerAppealInput,
  AppealInput,
  AppealStatus,
  CaseSubject,
  CloseReportInput,
  ExperienceReportInput,
  ModerationCaseSnapshot,
  ListingReportInput,
  ReceivedReportInput,
  ReportDecision,
  ReportEntrySnapshot,
} from './DTOs';
import {
  AppealConfirmedEvent,
  AppealReversedEvent,
  ReportAppealedEvent,
  ReportDismissedEvent,
  ReportMadeEvent,
  ReportUpheldEvent,
} from './ModerationCaseEvents';
import {
  AlreadyAppealed,
  AppealPeriodOver,
  CannotAnswerOwnDecision,
  CannotReportThisExperience,
  CannotReportThisListing,
  DecisionNotUpheld,
  ExperienceAlreadyReported,
  ListingAlreadyReported,
  NoOpenAppeal,
  NotTheOwner,
  ReportAlreadyClosed,
} from './ModerationCaseExceptions';
import { checkExperienceReportDetails, checkExperienceReportReason } from './ExperienceReportRules';
import { checkListingReportDetails, checkListingReportReason } from './ListingReportRules';
import { appealDeadline, checkAppealReason, checkClosingNote, checkReportReason } from './ReportRules';

/**
 * The case of one subject (ADR 66): a message, a published review, a listing, a passport photo or an experience, with the reports
 * made of it, kept for the administrators. Closing one report closes every open report of the subject, the same way and with the same note, so a subject is
 * decided once; the case's version lets one of two administrators win. A listing's case also keeps one open report per account
 * (ADR 65), and so does an experience's (the experience-catalog storm). Its id is born here, when the case is opened.
 *
 * The case keeps the account its subject belongs to, from the reports it receives (ADR 154): a decision is told to it, and an upheld
 * one may be appealed by it, once, within six months, and answered by another administrator than the one who decided. The reports a
 * decision closed together, with the same note, by the same administrator at the same instant, are one decision: an appeal of one of
 * them is the appeal of all.
 */
export class ModerationCase extends AggregateRoot {
  readonly #subject: CaseSubject;
  #ownerId: string | null;
  #reports: ReportEntrySnapshot[];

  private constructor(
    id: Id,
    subject: CaseSubject,
    ownerId: string | null,
    reports: ReportEntrySnapshot[],
    version: number,
  ) {
    super(id, version);
    this.#subject = subject;
    this.#ownerId = ownerId;
    this.#reports = reports;
  }

  /** Opens the case of a subject with no report yet. */
  static open(subject: CaseSubject): ModerationCase {
    return new ModerationCase(Id.generate(), { kind: subject.kind, subjectId: subject.subjectId }, null, [], 0);
  }

  /** Rebuilds a case from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ModerationCaseSnapshot): ModerationCase {
    const { id, version, kind, subjectId, ownerId, reports } = snapshot;
    const corrupted = reports.some(
      each =>
        (each.status === 'OPEN'
          ? each.closedAt !== null || each.note !== null
          : each.closedAt === null || each.note === null) ||
        (each.appeal != null && each.status !== 'UPHELD') ||
        (each.appeal != null && (each.appeal.status === 'OPEN') !== (each.appeal.answeredAt === null)),
    );
    if (corrupted) throw new Error(`Corrupted moderation case ${id}`);
    return new ModerationCase(new Id(id), { kind, subjectId }, ownerId, reports, version);
  }

  /** The account the subject belongs to, or null for a case kept before it was known (ADR 154). */
  get ownerId(): string | null {
    return this.#ownerId;
  }

  /** Whether the case holds the report with this id. */
  holds(reportId: string): boolean {
    return this.#reports.some(each => each.id === reportId);
  }

  /**
   * Reports the listing for the account, which the listing's host and its organisation's members may not do, and which must see it.
   * A reason and details are checked here, then a second open report by the same account is refused. Returns the report's id, born here.
   */
  reportListing(input: ListingReportInput): IResult<string> {
    if (!input.reporter.canSee) return Result.fail(new NotFoundException('Moderation', 'Listing not found'));
    if (input.reporter.isHost || input.reporter.isMember) {
      return Result.fail(new CannotReportThisListing(this.#subject.subjectId));
    }

    const reason = checkListingReportReason(input.reason);
    if (reason.isFailure()) return Result.fail(reason.error);
    const details = checkListingReportDetails(input.details);
    if (details.isFailure()) return Result.fail(details.error);

    const again = this.#reports.some(each => each.reporterId === input.reporterId && each.status === 'OPEN');
    if (again) return Result.fail(new ListingAlreadyReported(this.#subject.subjectId));

    const id = Id.generate().value;
    this.#ownerId = input.ownerId;
    this.#add({
      id,
      reporterId: input.reporterId,
      reason: reason.data,
      details: details.data,
      reportedAt: input.at.toISOString(),
    });
    this.record(ReportMadeEvent.set({ reportId: id, kind: 'listing', reporterId: input.reporterId }));
    return Result.ok(id);
  }

  /**
   * Reports the experience for the account, which its organiser side may not do, and which must be shown to anyone: one that is not
   * published, or that moderation suspended, is not found. A reason and details are checked here, as a listing report's, then a second
   * open report by the same account is refused. Returns the report's id, born here.
   */
  reportExperience(input: ExperienceReportInput): IResult<string> {
    if (input.reporter.isOrganiser) return Result.fail(new CannotReportThisExperience(this.#subject.subjectId));
    if (!input.reporter.isShown) return Result.fail(new NotFoundException('Moderation', 'Experience not found'));

    const reason = checkExperienceReportReason(input.reason);
    if (reason.isFailure()) return Result.fail(reason.error);
    const details = checkExperienceReportDetails(input.details);
    if (details.isFailure()) return Result.fail(details.error);

    const again = this.#reports.some(each => each.reporterId === input.reporterId && each.status === 'OPEN');
    if (again) return Result.fail(new ExperienceAlreadyReported(this.#subject.subjectId));

    const id = Id.generate().value;
    this.#ownerId = input.ownerId;
    this.#add({
      id,
      reporterId: input.reporterId,
      reason: reason.data,
      details: details.data,
      reportedAt: input.at.toISOString(),
    });
    this.record(ReportMadeEvent.set({ reportId: id, kind: 'experience', reporterId: input.reporterId }));
    return Result.ok(id);
  }

  /**
   * Keeps a report of a message or of a review, on the id the context that holds the thing gave it (ADR 58, ADR 63). The reason is
   * checked here too: it is this context's rule. A report the case already holds is kept once.
   */
  receive(input: ReceivedReportInput): IResult<string> {
    if (this.holds(input.id)) return Result.ok(input.id);
    const reason = checkReportReason(input.reason);
    if (reason.isFailure()) return Result.fail(reason.error);

    this.#ownerId = input.ownerId;
    this.#add({
      id: input.id,
      reporterId: input.reporterId,
      reason: reason.data,
      details: null,
      reportedAt: input.reportedAt,
    });
    this.record(ReportMadeEvent.set({ reportId: input.id, kind: this.#subject.kind, reporterId: input.reporterId }));
    return Result.ok(input.id);
  }

  /** Dismisses the report asked for, and every other open report of its subject, with the same note (ADR 66). */
  dismiss(input: CloseReportInput): IResult<string[]> {
    const closed = this.#close(input, 'DISMISSED');
    if (closed.isFailure()) return Result.fail(closed.error);
    this.record(
      ReportDismissedEvent.set({
        reportId: input.reportId,
        reportIds: closed.data.reportIds,
        kind: this.#subject.kind,
        subjectId: this.#subject.subjectId,
        closedBy: input.by,
        note: closed.data.note,
        at: input.at.toISOString(),
        ownerId: this.#ownerId,
        reporterIds: this.#reportersOf(closed.data.reportIds),
      }),
    );
    return Result.ok(closed.data.reportIds);
  }

  /** Upholds the report asked for, and every other open report of its subject, with the same note (ADR 66). */
  uphold(input: CloseReportInput): IResult<string[]> {
    const closed = this.#close(input, 'UPHELD');
    if (closed.isFailure()) return Result.fail(closed.error);
    this.record(
      ReportUpheldEvent.set({
        reportId: input.reportId,
        reportIds: closed.data.reportIds,
        kind: this.#subject.kind,
        subjectId: this.#subject.subjectId,
        closedBy: input.by,
        note: closed.data.note,
        at: input.at.toISOString(),
        ownerId: this.#ownerId,
        reporterIds: this.#reportersOf(closed.data.reportIds),
        appealUntil: this.#ownerId === null ? null : appealDeadline(input.at).toISOString(),
      }),
    );
    return Result.ok(closed.data.reportIds);
  }

  /**
   * The owner of the subject appeals the upheld decision that closed the report (ADR 154): only the owner, only an upheld decision,
   * once per decision, and within six months of it. The reason is 1 to 2,000 characters. The appeal is kept on the report named.
   */
  appeal(input: AppealInput): IResult<undefined> {
    const target = this.#reports.find(each => each.id === input.reportId);
    if (!target) return Result.fail(new NotFoundException('Moderation', 'Report not found'));
    if (this.#ownerId === null || this.#ownerId !== input.by) return Result.fail(new NotTheOwner(input.reportId));
    if (target.status !== 'UPHELD') return Result.fail(new DecisionNotUpheld(input.reportId, target.status));
    if (this.#decisionOf(target).some(each => each.appeal != null)) {
      return Result.fail(new AlreadyAppealed(input.reportId));
    }
    const until = appealDeadline(new Date(target.closedAt!));
    if (input.at.getTime() > until.getTime()) {
      return Result.fail(new AppealPeriodOver(input.reportId, until.toISOString()));
    }
    const reason = checkAppealReason(input.reason);
    if (reason.isFailure()) return Result.fail(reason.error);

    const at = input.at.toISOString();
    this.#reports = this.#reports.map(each =>
      each.id === target.id
        ? {
            ...each,
            appeal: { reason: reason.data, madeAt: at, status: 'OPEN', note: null, answeredBy: null, answeredAt: null },
          }
        : each,
    );
    this.record(
      ReportAppealedEvent.set({
        reportId: target.id,
        kind: this.#subject.kind,
        subjectId: this.#subject.subjectId,
        ownerId: input.by,
        reason: reason.data,
        at,
      }),
    );
    return Result.ok();
  }

  /** Another administrator than the one who decided confirms the decision an appeal contests: it stands (ADR 154). */
  confirmAppeal(input: AnswerAppealInput): IResult<undefined> {
    const answered = this.#answerAppeal(input, 'CONFIRMED');
    if (answered.isFailure()) return Result.fail(answered.error);
    this.record(AppealConfirmedEvent.set(answered.data));
    return Result.ok();
  }

  /** Another administrator than the one who decided reverses the decision an appeal contests: the subject is given back (ADR 154). */
  reverseAppeal(input: AnswerAppealInput): IResult<undefined> {
    const answered = this.#answerAppeal(input, 'REVERSED');
    if (answered.isFailure()) return Result.fail(answered.error);
    this.record(AppealReversedEvent.set(answered.data));
    return Result.ok();
  }

  /**
   * Answers the open appeal of the decision that closed the report named, refusing the administrator who took the decision. Answers
   * what the fact of the answer says.
   */
  #answerAppeal(
    input: AnswerAppealInput,
    status: Exclude<AppealStatus, 'OPEN'>,
  ): IResult<AppealConfirmedEvent['payload']> {
    const target = this.#reports.find(each => each.id === input.reportId);
    if (!target) return Result.fail(new NotFoundException('Moderation', 'Report not found'));
    const decision = target.status === 'UPHELD' ? this.#decisionOf(target) : [];
    const appealed = decision.find(each => each.appeal?.status === 'OPEN');
    if (!appealed || this.#ownerId === null) return Result.fail(new NoOpenAppeal(input.reportId));
    if (target.closedBy === input.by) return Result.fail(new CannotAnswerOwnDecision(input.reportId));
    const note = checkClosingNote(input.note);
    if (note.isFailure()) return Result.fail(note.error);

    const at = input.at.toISOString();
    this.#reports = this.#reports.map(each =>
      each.id === appealed.id && each.appeal
        ? { ...each, appeal: { ...each.appeal, status, note: note.data, answeredBy: input.by, answeredAt: at } }
        : each,
    );
    return Result.ok({
      reportId: appealed.id,
      kind: this.#subject.kind,
      subjectId: this.#subject.subjectId,
      ownerId: this.#ownerId,
      reporterIds: this.#reportersOf(decision.map(each => each.id)),
      answeredBy: input.by,
      note: note.data,
      at,
    });
  }

  /** The reports one decision closed together: the same way, by the same administrator, at the same instant. */
  #decisionOf(report: ReportEntrySnapshot): ReportEntrySnapshot[] {
    return this.#reports.filter(
      each => each.status === report.status && each.closedBy === report.closedBy && each.closedAt === report.closedAt,
    );
  }

  /** The accounts that made these reports, each once. */
  #reportersOf(reportIds: string[]): string[] {
    const reporters = this.#reports.filter(each => reportIds.includes(each.id)).map(each => each.reporterId);
    return [...new Set(reporters)];
  }

  /**
   * Closes the report asked for and every other open report of the subject, the same way and with the same note. A report already
   * closed is refused: it is closed once. Returns the ids of the reports closed and the note they were closed with.
   */
  #close(input: CloseReportInput, decision: ReportDecision): IResult<{ reportIds: string[]; note: string }> {
    const target = this.#reports.find(each => each.id === input.reportId);
    if (!target) return Result.fail(new NotFoundException('Moderation', 'Report not found'));
    const note = checkClosingNote(input.note);
    if (note.isFailure()) return Result.fail(note.error);
    if (target.status !== 'OPEN') return Result.fail(new ReportAlreadyClosed(input.reportId, target.status));

    const at = input.at.toISOString();
    const closed: string[] = [];
    this.#reports = this.#reports.map(each => {
      if (each.status !== 'OPEN') return each;
      closed.push(each.id);
      return { ...each, status: decision, note: note.data, closedBy: input.by, closedAt: at };
    });
    return Result.ok({ reportIds: closed, note: note.data });
  }

  toSnapshot(): ModerationCaseSnapshot {
    return {
      id: this._id.value,
      version: this.version,
      kind: this.#subject.kind,
      subjectId: this.#subject.subjectId,
      ownerId: this.#ownerId,
      reports: [...this.#reports],
    };
  }

  #add(entry: Pick<ReportEntrySnapshot, 'id' | 'reporterId' | 'reason' | 'details' | 'reportedAt'>): void {
    this.#reports = [
      ...this.#reports,
      { ...entry, status: 'OPEN', note: null, closedBy: null, closedAt: null, appeal: null },
    ];
  }
}
