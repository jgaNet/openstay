import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ExperienceSearch } from '@Contexts/Experiences/Domain/Experience/ExperienceSearch';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { ExperienceSearchPage } from '@Contexts/Experiences/Domain/Experience/ReadModels';

/** What a search of experiences is asked with, each value as the query string gave it. */
export type SearchExperiencesQuery = {
  lat?: string;
  lng?: string;
  radiusKm?: string;
  category?: string;
  from?: string;
  to?: string;
  free?: string;
  maxPrice?: string;
  currency?: string;
  cursor?: string;
  limit?: string;
  /** The reader's languages, which each card's title is read in when the experience is translated into one. */
  acceptLanguage?: string | null;
};

/**
 * A page of the published experiences around a point, for anyone (the experience-catalog storm): the nearest first, then by id, with
 * the cursor of the next page; on dates, free ones only or under a price ceiling when it says so. A search that makes no sense is
 * refused by the rule it breaks.
 */
export class SearchExperiencesQueryHandler extends QueryHandler<
  IExperienceQueries,
  SearchExperiencesQuery,
  IResult<ExperienceSearchPage>
> {
  async execute(
    { acceptLanguage = null, ...query }: SearchExperiencesQuery,
    _context: ExecutionContext,
  ): Promise<IResult<ExperienceSearchPage>> {
    const search = ExperienceSearch.create(query);
    if (search.isFailure()) return Result.fail(search.error);
    return Result.ok(await this.queries.searchPublished(search.data, acceptLanguage));
  }
}
