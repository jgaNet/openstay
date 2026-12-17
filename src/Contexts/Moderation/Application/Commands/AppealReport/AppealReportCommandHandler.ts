import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';

import { AppealReportCommandEvent } from './AppealReportCommandEvent';

/**
 * The account an upheld decision concerns appeals it (ADR 154, DSA art. 20). The case of the report's subject decides: only its owner,
 * only an upheld decision, once, within six months of it, with a reason. The result is the report's id and that its appeal is open.
 */
export class AppealReportCommandHandler extends CommandHandler<AppealReportCommandEvent> {
  constructor(
    private readonly cases: IModerationCaseRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: AppealReportCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Moderation');
    if (by.isFailure()) return by;

    const moderationCase = await this.cases.findByReport(payload.reportId);
    if (!moderationCase) return Result.fail(new NotFoundException('Moderation', 'Report not found'));

    const appealed = moderationCase.appeal({
      reportId: payload.reportId,
      by: by.data.value,
      reason: payload.reason,
      at: this.clock(),
    });
    if (appealed.isFailure()) return appealed;

    const saved = await this.cases.save(moderationCase);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(moderationCase, context);
    return Result.ok({ id: payload.reportId, appeal: 'open' });
  }
}
