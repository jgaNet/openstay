import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { checkTranslation } from '@Contexts/Experiences/Domain/Experience/ExperienceRules';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { TranslateExperienceCommandEvent } from './TranslateExperienceCommandEvent';

/**
 * Writes an experience's title and description in a language other than its default one, as its organiser, replacing that language's
 * translation. Its answer is the experience's id.
 */
export class TranslateExperienceCommandHandler extends CommandHandler<TranslateExperienceCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: TranslateExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const translation = checkTranslation(payload);
    if (translation.isFailure()) return translation;

    const translated = experience.data.translate(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      translation.data,
      this.clock(),
    );
    if (translated.isFailure()) return translated;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: translated.data });
  }
}
