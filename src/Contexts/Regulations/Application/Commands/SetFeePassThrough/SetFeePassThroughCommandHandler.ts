import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { PassThroughCountries } from '@Contexts/Regulations/Domain/PassThroughCountries/PassThroughCountries';
import { IPassThroughCountriesRepository } from '@Contexts/Regulations/Domain/PassThroughCountries/Ports/IPassThroughCountriesRepository';
import { IAdministrators } from '@Contexts/Regulations/Application/Ports/IAdministrators';

import { SetFeePassThroughCommandEvent } from './SetFeePassThroughCommandEvent';

/**
 * Sets the countries where a card fee may be passed on when an administrator asks (feature 90, ADR 89). Only an administrator sets
 * them: Accounts decides who is one, through the port, and anyone else is refused at once with NotAllowed. The list replaces the one
 * there was; the time it is set is the clock's, given by the wiring, and the aggregate refuses a country Port Ouvert does not list.
 */
export class SetFeePassThroughCommandHandler extends CommandHandler<SetFeePassThroughCommandEvent> {
  constructor(
    private readonly lists: IPassThroughCountriesRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: SetFeePassThroughCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Regulations');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(
        new NotAllowedException('Regulations', 'Only an administrator sets the countries a card fee is passed on in'),
      );
    }
    return Result.ok();
  }

  async execute({ payload }: SetFeePassThroughCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Regulations');
    if (by.isFailure()) return by;

    const decision = { countries: payload.countries, adminId: by.data.value, at: this.clock().toISOString() };

    const existing = await this.lists.current();
    let list: PassThroughCountries;
    if (existing) {
      const revised = existing.revise(decision);
      if (revised.isFailure()) return revised;
      list = existing;
    } else {
      const created = PassThroughCountries.establish(decision);
      if (created.isFailure()) return created;
      list = created.data;
    }

    const saved = await this.lists.save(list);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(list, context);
    return Result.ok({ countries: list.countries });
  }
}
