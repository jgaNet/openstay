import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';
import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import { IApprovals } from '@Contexts/Moderation/Application/Ports/IApprovals';
import { runOnApproval } from '@SharedKernel/Application/Approvals';
import { digestOfReport } from '@Contexts/Moderation/Domain/ModerationCase/ReportDigest';

import { DismissReportCommandEvent } from './DismissReportCommandEvent';

/**
 * An administrator dismisses a report of the queue (ADR 66). Only an administrator, which Accounts says, may. The case of the report's
 * subject decides whether it may be dismissed, and dismisses every open report of the subject with it; the case is saved at the version
 * it was read at, so of two administrators closing one report, one wins and the other is refused as closed already. The result is the
 * report's id and how it is closed now.
 */
export class DismissReportCommandHandler extends CommandHandler<DismissReportCommandEvent> {
  constructor(
    private readonly cases: IModerationCaseRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /** A decision asked with an approval (ADR 117) uses it first, for the report as it is now, and gives it back when refused. */
  override async handle(
    operation: IOperation<DismissReportCommandEvent>,
  ): Promise<IOperation<DismissReportCommandEvent>> {
    return runOnApproval(
      operation,
      this.approvals,
      'DismissReport',
      { id: operation.event.payload.reportId, arguments: { note: operation.event.payload.note } },
      async () => {
        const { reportId } = operation.event.payload;
        const moderationCase = (await this.cases.findByReport(reportId))?.toSnapshot();
        const report = moderationCase?.reports.find(each => each.id === reportId);
        return moderationCase && report
          ? digestOfReport({ ...report, kind: moderationCase.kind, subjectId: moderationCase.subjectId })
          : '';
      },
      this.clock(),
      each => super.handle(each),
    );
  }

  protected async guard(_: DismissReportCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Moderation');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Moderation', 'Only an administrator closes a report'));
    }
    return Result.ok();
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: DismissReportCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: DismissReportCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Moderation');
    if (by.isFailure()) return by;

    const moderationCase = await this.cases.findByReport(payload.reportId);
    if (!moderationCase) return Result.fail(new NotFoundException('Moderation', 'Report not found'));

    const dismissed = moderationCase.dismiss({
      reportId: payload.reportId,
      note: payload.note,
      by: by.data.value,
      at: this.clock(),
    });
    if (dismissed.isFailure()) return dismissed;

    const saved = await this.cases.save(moderationCase);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(moderationCase, context);
    return Result.ok({ id: payload.reportId, status: 'dismissed' });
  }
}
