import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { Id, IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { Role } from '@SharedKernel/Domain';
import { runOnApproval } from '@SharedKernel/Application/Approvals';

import { digestNow, experienceOf } from '@Contexts/Experiences/Application/Loading';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IApprovals } from '@Contexts/Experiences/Application/Ports/IApprovals';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';
import { ReinstatementNote } from '@Contexts/Experiences/Domain/Experience/ReinstatementNote';

import { ReinstateExperienceCommandEvent } from './ReinstateExperienceCommandEvent';

/**
 * Shows again an experience an upheld report suspended, when an administrator asks and says why (the experience-catalog storm). Only
 * an administrator reinstates: Accounts decides who is one, through the port Experiences owns; the experience refuses one moderation
 * did not suspend. Its answer is the experience's id and its status, which reinstating leaves as its organiser set it.
 */
export class ReinstateExperienceCommandHandler extends CommandHandler<ReinstateExperienceCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /** A reinstatement asked with an approval (ADR 117) uses it first, for the experience as it is now and the note, and settles it. */
  override async handle(
    operation: IOperation<ReinstateExperienceCommandEvent>,
  ): Promise<IOperation<ReinstateExperienceCommandEvent>> {
    const { experienceId, note } = operation.event.payload;
    return runOnApproval(
      operation,
      this.approvals,
      'ReinstateExperience',
      { id: experienceId, arguments: { note } },
      async () => digestNow(this.experiences, experienceId),
      this.clock(),
      each => super.handle(each),
    );
  }

  /** Only an administrator reaches it, as Accounts says who is one (NotAllowed otherwise), before anything is read. */
  protected async guard(_: ReinstateExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const subjectId = context.auth.subjectId;
    if (!subjectId) return Result.fail(new NotAllowedException('Experiences', 'Authentication required'));
    if (context.auth.role === Role.ADMIN || (await this.organisers.isAdministrator(subjectId))) return Result.ok();
    return Result.fail(new NotAllowedException('Experiences', 'Only an administrator reinstates an experience'));
  }

  async execute({ payload }: ReinstateExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = new Id(context.auth.subjectId!);

    const note = ReinstatementNote.create(payload.note);
    if (note.isFailure()) return note;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const reinstated = experience.data.reinstate(note.data, by, this.clock());
    if (reinstated.isFailure()) return reinstated;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: reinstated.data, status: experience.data.status });
  }
}
