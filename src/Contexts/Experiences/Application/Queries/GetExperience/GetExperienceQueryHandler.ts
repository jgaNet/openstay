import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { callerIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { mayRead } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import {
  ExperiencePageView,
  ExperienceView,
  NEXT_OCCURRENCES_SHOWN,
} from '@Contexts/Experiences/Domain/Experience/ReadModels';
import { bindingOfView, digestOfExperience } from '@Contexts/Experiences/Domain/Experience/ExperienceDigest';

export type GetExperienceQuery = { experienceId: string; acceptLanguage?: string | null };

/**
 * The experience a reader may read, in the reader's language when it is translated into it, or null: a published one moderation did
 * not suspend by anyone; a draft, an unpublished or an archived one by its organiser side only — the account that drafted it for
 * itself, or the owner, a manager or a viewer of its organisation, as Accounts says it now — and one moderation suspended by its
 * organiser side and the administrators, as Accounts says who is one; to anyone else it does not exist. Its occurrences are read by
 * the same readers.
 */
export async function readableExperience(
  queries: IExperienceQueries,
  organisers: IExperienceOrganisers,
  experienceId: string,
  context: ExecutionContext,
  acceptLanguage: string | null = null,
): Promise<ExperienceView | null> {
  const view = await queries.findView(experienceId, acceptLanguage);
  if (!view) return null;
  if (view.status === 'published' && view.suspendedAt === null) return view;
  const caller = await callerIn(view.organisationId, context, organisers);
  if (caller === null) return null;
  if (mayRead(view, caller)) return view;
  return view.suspendedAt !== null && (await organisers.isAdministrator(caller.id.value)) ? view : null;
}

/**
 * An experience, with its opening hours, its best times and its next scheduled occurrences not over yet by the clock (at most five),
 * for whoever may read it; to anyone else it does not exist. Its digest is the experience's as it is in its own language, whichever
 * language it is read in (ADR 100).
 */
export class GetExperienceQueryHandler extends QueryHandler<
  IExperienceQueries,
  GetExperienceQuery,
  IResult<ExperiencePageView>
> {
  constructor(
    queries: IExperienceQueries,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(
    { experienceId, acceptLanguage = null }: GetExperienceQuery,
    context: ExecutionContext,
  ): Promise<IResult<ExperiencePageView>> {
    const view = await readableExperience(this.queries, this.organisers, experienceId, context, acceptLanguage);
    if (!view) return Result.fail(new NotFoundException('Experiences', 'Experience not found'));
    const nextOccurrences = await this.queries.findNextOccurrences(view.id, this.clock(), NEXT_OCCURRENCES_SHOWN);
    const own = view.language === view.defaultLanguage ? view : await this.queries.findView(view.id, null);
    return Result.ok({ ...view, nextOccurrences, digest: digestOfExperience(bindingOfView(own ?? view)) });
  }
}
