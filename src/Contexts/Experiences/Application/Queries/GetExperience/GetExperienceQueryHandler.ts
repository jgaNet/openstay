import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { callerIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { mayRead } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { ExperienceView } from '@Contexts/Experiences/Domain/Experience/ReadModels';

export type GetExperienceQuery = { experienceId: string };

/**
 * An experience. A published one is read by anyone; a draft by its organiser side only — the account that drafted it for itself, or the
 * owner, a manager or a viewer of its organisation, as Accounts says it now — and to anyone else it does not exist.
 */
export class GetExperienceQueryHandler extends QueryHandler<
  IExperienceQueries,
  GetExperienceQuery,
  IResult<ExperienceView>
> {
  constructor(
    queries: IExperienceQueries,
    private readonly organisers: IExperienceOrganisers,
  ) {
    super(queries);
  }

  async execute({ experienceId }: GetExperienceQuery, context: ExecutionContext): Promise<IResult<ExperienceView>> {
    const view = await this.queries.findView(experienceId);
    if (view && (view.status === 'published' || (await this.readsDraft(view, context)))) return Result.ok(view);
    return Result.fail(new NotFoundException('Experiences', 'Experience not found'));
  }

  private async readsDraft(view: ExperienceView, context: ExecutionContext): Promise<boolean> {
    const caller = await callerIn(view.organisationId, context, this.organisers);
    return caller !== null && mayRead(view, caller);
  }
}
