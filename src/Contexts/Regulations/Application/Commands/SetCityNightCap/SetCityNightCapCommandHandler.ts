import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock } from '@SharedKernel/Application/Clock';

import { CityName } from '@Contexts/Regulations/Domain/CityRules/CityName';
import { CityRules } from '@Contexts/Regulations/Domain/CityRules/CityRules';
import { ICityRulesRepository } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRulesRepository';
import { IAdministrators } from '@Contexts/Regulations/Application/Ports/IAdministrators';

import { SetCityNightCapCommandEvent } from './SetCityNightCapCommandEvent';

/**
 * Sets a city's night cap when an administrator asks (feature 93, ADR 92). Only an administrator sets it: Accounts decides who is one, through
 * the port, and anyone else is refused at once with NotAllowed. The time it is set is given by the clock through the wiring. A city with no rule
 * yet starts from the rules that need nothing, and keeps the rules it has. The aggregate refuses a cap that is not a whole number from 1 to 365,
 * and the city keeps the cap it had. Bookings are not touched: the cap refuses what comes after it.
 */
export class SetCityNightCapCommandHandler extends CommandHandler<SetCityNightCapCommandEvent> {
  constructor(
    private readonly rules: ICityRulesRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: SetCityNightCapCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Regulations');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Regulations', "Only an administrator sets a city's night cap"));
    }
    return Result.ok();
  }

  async execute({ payload }: SetCityNightCapCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Regulations');
    if (by.isFailure()) return by;

    const city = CityName.create(payload.city);
    if (city.isFailure()) return city;

    const at = this.clock();
    const existing = await this.rules.findByCity(city.data.value);
    const rules = existing ?? CityRules.startOf(city.data.value);
    const set = rules.setNightCap(payload.nights, { adminId: by.data.value, at: at.toISOString() });
    if (set.isFailure()) return set;

    const saved = await this.rules.save(rules);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(rules, context);
    return Result.ok({ nights: set.data });
  }
}
