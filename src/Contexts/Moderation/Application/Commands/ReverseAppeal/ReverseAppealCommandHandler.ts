import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { runOnApproval } from '@SharedKernel/Application/Approvals';

import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';
import { IAdministrators } from '@Contexts/Moderation/Application/Ports/IAdministrators';
import { IApprovals } from '@Contexts/Moderation/Application/Ports/IApprovals';
import { appealDigestOf } from '@Contexts/Moderation/Application/Commands/AnswerAppeal/AppealDigest';

import { ReverseAppealCommandEvent } from './ReverseAppealCommandEvent';

/**
 * An administrator reverses the decision an appeal contests (ADR 154): the subject is given back by the contexts that took it. Only an administrator, which Accounts says, and not the
 * one who took the decision, which the case decides. The result is the report's id and how the appeal was answered.
 */
export class ReverseAppealCommandHandler extends CommandHandler<ReverseAppealCommandEvent> {
  constructor(
    private readonly cases: IModerationCaseRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /** An answer asked with an approval (ADR 117) uses it first, for the appeal as it is now, and gives it back when refused. */
  override async handle(
    operation: IOperation<ReverseAppealCommandEvent>,
  ): Promise<IOperation<ReverseAppealCommandEvent>> {
    const { reportId, note } = operation.event.payload;
    return runOnApproval(
      operation,
      this.approvals,
      'ReverseAppeal',
      { id: reportId, arguments: { note } },
      () => appealDigestOf(this.cases, reportId),
      this.clock(),
      each => super.handle(each),
    );
  }

  protected async guard(_: ReverseAppealCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Moderation');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Moderation', 'Only an administrator answers an appeal'));
    }
    return Result.ok();
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: ReverseAppealCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute({ payload }: ReverseAppealCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Moderation');
    if (by.isFailure()) return by;

    const moderationCase = await this.cases.findByReport(payload.reportId);
    if (!moderationCase) return Result.fail(new NotFoundException('Moderation', 'Report not found'));

    const answered = moderationCase.reverseAppeal({
      reportId: payload.reportId,
      note: payload.note,
      by: by.data.value,
      at: this.clock(),
    });
    if (answered.isFailure()) return answered;

    const saved = await this.cases.save(moderationCase);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(moderationCase, context);
    return Result.ok({ id: payload.reportId, appeal: 'reversed' });
  }
}
