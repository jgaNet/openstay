import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';

import { CityName } from '@Contexts/Regulations/Domain/CityRules/CityName';
import { CityRules } from '@Contexts/Regulations/Domain/CityRules/CityRules';
import { ICityRulesRepository } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRulesRepository';
import { IAdministrators } from '@Contexts/Regulations/Application/Ports/IAdministrators';

import { SetCityTouristTaxCommandEvent } from './SetCityTouristTaxCommandEvent';

/**
 * Sets a city's tourist tax rule from the day it starts when an administrator asks (feature 91, ADR 90; feature 92, ADR 91). Only an
 * administrator sets it: Accounts decides who is one, through the port, and anyone else is refused at once with NotAllowed. The day it starts
 * is the one given, or today by the clock (the clock is given by the wiring, and so is the time it was set). A rule from that day replaces the
 * one the city had from it; the others stay. A city with no rule yet starts from the rules that need nothing, and the registration rule it has
 * is kept. The aggregate refuses a rule whose values are not allowed, or a day before today, and the city keeps the rules it had.
 */
export class SetCityTouristTaxCommandHandler extends CommandHandler<SetCityTouristTaxCommandEvent> {
  constructor(
    private readonly rules: ICityRulesRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: SetCityTouristTaxCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Regulations');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Regulations', "Only an administrator sets a city's tourist tax"));
    }
    return Result.ok();
  }

  async execute({ payload }: SetCityTouristTaxCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Regulations');
    if (by.isFailure()) return by;

    const city = CityName.create(payload.city);
    if (city.isFailure()) return city;

    const at = this.clock();
    const existing = await this.rules.findByCity(city.data.value);
    const rules = existing ?? CityRules.startOf(city.data.value);
    const set = rules.setTouristTax(payload, { today: dayOf(at), adminId: by.data.value, at: at.toISOString() });
    if (set.isFailure()) return set;

    const saved = await this.rules.save(rules);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(rules, context);
    return Result.ok(set.data);
  }
}
