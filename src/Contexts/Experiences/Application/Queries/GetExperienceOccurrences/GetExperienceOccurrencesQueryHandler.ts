import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { readableExperience } from '@Contexts/Experiences/Application/Queries/GetExperience/GetExperienceQueryHandler';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { OccurrenceView } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ReadModels';

export type GetExperienceOccurrencesQuery = { experienceId: string };

/**
 * Every occurrence of an experience, cancelled ones marked so, the first to start first: for anyone when it is published, for its
 * organiser side when it is a draft, as the experience itself is read; to anyone else it does not exist.
 */
export class GetExperienceOccurrencesQueryHandler extends QueryHandler<
  IExperienceQueries,
  GetExperienceOccurrencesQuery,
  IResult<OccurrenceView[]>
> {
  constructor(
    queries: IExperienceQueries,
    private readonly organisers: IExperienceOrganisers,
  ) {
    super(queries);
  }

  async execute(
    { experienceId }: GetExperienceOccurrencesQuery,
    context: ExecutionContext,
  ): Promise<IResult<OccurrenceView[]>> {
    const view = await readableExperience(this.queries, this.organisers, experienceId, context);
    if (!view) return Result.fail(new NotFoundException('Experiences', 'Experience not found'));
    return Result.ok(await this.queries.findOccurrences(view.id));
  }
}
