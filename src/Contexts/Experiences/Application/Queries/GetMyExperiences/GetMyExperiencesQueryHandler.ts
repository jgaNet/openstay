import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { ExperienceView } from '@Contexts/Experiences/Domain/Experience/ReadModels';

/**
 * The experiences of the signed-in account's organiser side, whatever their status: those it drafted for itself and those of every
 * organisation it owns or is a member of, as Accounts says it now, the most recently drafted first.
 */
export class GetMyExperiencesQueryHandler extends QueryHandler<
  IExperienceQueries,
  Record<string, never>,
  IResult<ExperienceView[]>
> {
  constructor(
    queries: IExperienceQueries,
    private readonly organisers: IExperienceOrganisers,
  ) {
    super(queries);
  }

  async execute(_: Record<string, never>, context: ExecutionContext): Promise<IResult<ExperienceView[]>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return Result.fail(by.error);

    const organisationIds = await this.organisers.organisationIdsOf(by.data.value);
    return Result.ok(await this.queries.findByOrganisers(by.data.value, organisationIds));
  }
}
