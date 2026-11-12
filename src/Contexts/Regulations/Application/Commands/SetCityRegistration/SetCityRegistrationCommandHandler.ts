import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { CityName } from '@Contexts/Regulations/Domain/CityRules/CityName';
import { CityRules } from '@Contexts/Regulations/Domain/CityRules/CityRules';
import { ICityRulesRepository } from '@Contexts/Regulations/Domain/CityRules/Ports/ICityRulesRepository';
import { IAdministrators } from '@Contexts/Regulations/Application/Ports/IAdministrators';

import { SetCityRegistrationCommandEvent } from './SetCityRegistrationCommandEvent';

/**
 * Sets a city's registration rule when an administrator asks (feature 79). Only an administrator sets it: Accounts decides who is one,
 * through the port (ADR 41, ADR 81), and anyone else is refused at once with NotAllowed. The rule replaces the one the city had; the time
 * it was set is the clock's, given by the wiring, and the aggregate refuses a rule that needs a pattern it does not name, or a pattern
 * that is not a regular expression.
 */
export class SetCityRegistrationCommandHandler extends CommandHandler<SetCityRegistrationCommandEvent> {
  constructor(
    private readonly rules: ICityRulesRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: SetCityRegistrationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Regulations');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(
        new NotAllowedException('Regulations', "Only an administrator sets a city's registration rule"),
      );
    }
    return Result.ok();
  }

  async execute({ payload }: SetCityRegistrationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Regulations');
    if (by.isFailure()) return by;

    const city = CityName.create(payload.city);
    if (city.isFailure()) return city;

    const decision = {
      required: payload.required,
      pattern: payload.pattern,
      adminId: by.data.value,
      at: this.clock().toISOString(),
    };

    const existing = await this.rules.findByCity(city.data.value);
    let rules: CityRules;
    if (existing) {
      const replaced = existing.replace(decision);
      if (replaced.isFailure()) return replaced;
      rules = existing;
    } else {
      const created = CityRules.create({ city: city.data.value, ...decision });
      if (created.isFailure()) return created;
      rules = created.data;
    }

    const saved = await this.rules.save(rules);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(rules, context);
    return Result.ok({ required: rules.required, pattern: rules.pattern });
  }
}
