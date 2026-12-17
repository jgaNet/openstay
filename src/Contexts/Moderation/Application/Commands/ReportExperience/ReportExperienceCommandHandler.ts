import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ModerationCase } from '@Contexts/Moderation/Domain/ModerationCase/ModerationCase';
import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';
import { IReportableExperiences } from '@Contexts/Moderation/Application/Ports/IReportableExperiences';

import { ReportExperienceCommandEvent } from './ReportExperienceCommandEvent';

/**
 * A signed-in account reports an experience shown to anyone, once while the report is open, as a listing is reported (the
 * experience-catalog storm, ADR 65). The case of the experience decides what may be reported; the experience's facts are asked of
 * Experiences through a port Moderation owns (ReportableExperiences). An experience that does not exist is a not-found. The result is
 * the report's id.
 */
export class ReportExperienceCommandHandler extends CommandHandler<ReportExperienceCommandEvent> {
  constructor(
    private readonly cases: IModerationCaseRepository,
    private readonly experiences: IReportableExperiences,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: ReportExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Moderation');
    if (by.isFailure()) return by;
    const reporterId = by.data.value;

    const experience = await this.experiences.findExperience(payload.experienceId, reporterId);
    if (!experience) return Result.fail(new NotFoundException('Moderation', 'Experience not found'));

    const subject = { kind: 'experience' as const, subjectId: payload.experienceId };
    const moderationCase = (await this.cases.findBySubject(subject)) ?? ModerationCase.open(subject);
    const reported = moderationCase.reportExperience({
      reporterId,
      ownerId: experience.ownerId,
      reason: payload.reason,
      details: payload.details,
      at: this.clock(),
      reporter: experience,
    });
    if (reported.isFailure()) return reported;

    const saved = await this.cases.save(moderationCase);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(moderationCase, context);
    return Result.ok({ id: reported.data });
  }
}
