import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { Id, IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { AccountClosedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

/**
 * The anti-corruption reaction to Accounts' word that an account closed (the experience-catalog storm), as Listings archives a closed
 * host's listings: the experiences the account drafted for itself are archived as it, at the clock's now, in the same transaction as
 * each archive is saved; those it drafted for an organisation stay with the organisation. One already archived is left as it is, so a
 * fact delivered twice changes nothing the second time.
 */
export class AccountClosedIntegrationEventHandler extends EventHandler<AccountClosedIntegrationEvent> {
  constructor(
    private readonly experiences: IExperienceRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: AccountClosedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const account = { id: new Id(event.payload.accountId), permission: null };

    for (const experience of await this.experiences.findOwnBy(event.payload.accountId)) {
      if (experience.status === 'archived') continue;

      const archived = experience.archive(account, this.clock());
      if (archived.isFailure()) return archived;

      const saved = await this.experiences.save(experience);
      if (saved.isFailure()) return saved;
      publishDomainEvents(experience, context);
    }
    return Result.ok();
  }
}
