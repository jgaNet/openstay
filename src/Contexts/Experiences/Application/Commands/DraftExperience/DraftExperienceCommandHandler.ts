import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { DraftExperienceCommandEvent } from './DraftExperienceCommandEvent';

/**
 * Drafts an experience for the signed-in account, or for an organisation it owns or manages, as Accounts says it now (ADR 27). The
 * answer is the new experience's id.
 */
export class DraftExperienceCommandHandler extends CommandHandler<DraftExperienceCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: DraftExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const organisationId = payload.organisationId ?? null;
    const drafted = Experience.draft({
      by: await actorIn(organisationId, by.data, this.organisers),
      organisationId,
      at: this.clock(),
    });
    if (drafted.isFailure()) return drafted;

    const saved = await this.experiences.save(drafted.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(drafted.data, context);
    return Result.ok({ id: drafted.data._id.value });
  }
}
