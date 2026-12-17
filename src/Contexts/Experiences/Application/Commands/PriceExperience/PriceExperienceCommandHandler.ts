import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { experienceOf } from '@Contexts/Experiences/Application/Loading';
import { actorIn } from '@Contexts/Experiences/Application/Organisers';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { checkPrice } from '@Contexts/Experiences/Domain/Experience/ExperienceRules';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

import { PriceExperienceCommandEvent } from './PriceExperienceCommandEvent';

/** Sets an experience's indicative price, as its organiser, replacing the one it had. Its answer is the experience's id. */
export class PriceExperienceCommandHandler extends CommandHandler<PriceExperienceCommandEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly organisers: IExperienceOrganisers,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: PriceExperienceCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Experiences');
    if (by.isFailure()) return by;

    const experience = await experienceOf(this.experiences, payload.experienceId);
    if (experience.isFailure()) return experience;

    const price = checkPrice(payload);
    if (price.isFailure()) return price;

    const priced = experience.data.price(
      await actorIn(experience.data.organiser.organisationId, by.data, this.organisers),
      price.data,
      this.clock(),
    );
    if (priced.isFailure()) return priced;

    const saved = await this.experiences.save(experience.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(experience.data, context);
    return Result.ok({ id: priced.data });
  }
}
