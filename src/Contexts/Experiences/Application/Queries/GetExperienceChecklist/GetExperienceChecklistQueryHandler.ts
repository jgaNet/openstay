import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import {
  CHECKLIST_STEPS,
  ChecklistFacts,
  isRequired,
  publishBlockers,
} from '@Contexts/Experiences/Domain/Experience/ExperienceChecklist';
import { mayRead } from '@Contexts/Experiences/Domain/Experience/Organiser';
import { IExperienceQueries } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceQueries';
import { ExperienceChecklistView } from '@Contexts/Experiences/Domain/Experience/ReadModels';

export type GetExperienceChecklistQuery = { experienceId: string };

/**
 * The checklist of an experience (the experience-catalog storm), for its organiser side only — the account that drafted it for itself,
 * or the owner, a manager or a viewer of its organisation, as Accounts says it now; to anyone else it does not exist, and nobody signed
 * in is refused. Each step says whether it is done and whether publishing requires it: described, placed, its access mode set and
 * priced are required; a photo, a schedule — occurrences not over yet by the clock, opening hours — or best times, and a translation are
 * recommended. `publishBlockers` names what publishing refuses while a required step is not done, in the order it refuses them. It
 * decides nothing and changes nothing.
 */
export class GetExperienceChecklistQueryHandler extends QueryHandler<
  IExperienceQueries,
  GetExperienceChecklistQuery,
  IResult<ExperienceChecklistView>
> {
  constructor(
    queries: IExperienceQueries,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute(
    { experienceId }: GetExperienceChecklistQuery,
    context: ExecutionContext,
  ): Promise<IResult<ExperienceChecklistView>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return Result.fail(by.error);

    const view = await this.queries.findView(experienceId);
    if (!view || !mayRead(view, await actorIn(view.organisationId, by.data, this.organisers))) {
      return Result.fail(new NotFoundException('Experiences', 'Experience not found'));
    }

    const scheduled =
      view.openingHours !== null ||
      view.bestTimes.length > 0 ||
      (await this.queries.findNextOccurrences(view.id, this.clock(), 1)).length > 0;
    const facts: ChecklistFacts = {
      description: view.defaultLanguage !== null,
      location: view.location !== null,
      access: view.access !== null,
      price: view.price !== null,
      photos: view.photos.length > 0,
      schedule: scheduled,
      translations: view.translations.length > 0,
    };
    const steps = CHECKLIST_STEPS.map(key => ({ key, done: facts[key], required: isRequired(key) }));
    return Result.ok({
      experienceId: view.id,
      status: view.status,
      progress: { done: steps.filter(step => step.done).length, total: steps.length },
      steps,
      publishBlockers: publishBlockers(facts).map(blocker => ({ code: blocker.type, message: blocker.message })),
    });
  }
}
