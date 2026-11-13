import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ExchangeRates } from '@Contexts/Pricing/Domain/ExchangeRates/ExchangeRates';
import { IExchangeRatesRepository } from '@Contexts/Pricing/Domain/ExchangeRates/Ports/IExchangeRatesRepository';
import { ExchangeRatesView, viewOf } from '@Contexts/Pricing/Domain/ExchangeRates/ExchangeRatesReadModels';
import { IAdministrators } from '@Contexts/Pricing/Application/Ports/IAdministrators';

import { SetRatesCommandEvent } from './SetRatesCommandEvent';

/**
 * Sets the exchange rates when an administrator asks (feature 88, ADR 87). Only an administrator sets them: Accounts decides who is one,
 * through the port, and anyone else is refused at once with NotAllowed. The rates replace the ones there were; the time they were set is
 * the clock's, given by the wiring, and the aggregate refuses a base that is not the euro, a rate for another currency, or a rate that is
 * not a number above 0 with at most six decimals.
 */
export class SetRatesCommandHandler extends CommandHandler<SetRatesCommandEvent> {
  constructor(
    private readonly rates: IExchangeRatesRepository,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super();
  }

  protected async guard(_: SetRatesCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Pricing');
    if (caller.isFailure()) return Result.fail(caller.error);
    if (!(await this.administrators.isAdministrator(caller.data.value))) {
      return Result.fail(new NotAllowedException('Pricing', 'Only an administrator sets the exchange rates'));
    }
    return Result.ok();
  }

  async execute({ payload }: SetRatesCommandEvent, context: ExecutionContext): Promise<IResult<ExchangeRatesView>> {
    const by = requireSignedIn(context, 'Pricing');
    if (by.isFailure()) return Result.fail(by.error);

    const decision = {
      base: payload.base,
      rates: payload.rates,
      adminId: by.data.value,
      at: this.clock().toISOString(),
    };

    const existing = await this.rates.current();
    let rates: ExchangeRates;
    if (existing) {
      const replaced = existing.revise(decision);
      if (replaced.isFailure()) return Result.fail(replaced.error);
      rates = existing;
    } else {
      const created = ExchangeRates.establish(decision);
      if (created.isFailure()) return Result.fail(created.error);
      rates = created.data;
    }

    const saved = await this.rates.save(rates);
    if (saved.isFailure()) return Result.fail(saved.error);

    this.publishDomainEvents(rates, context);
    return Result.ok(viewOf(rates.rates));
  }
}
