import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IExchangeRateQueries } from '@Contexts/Pricing/Domain/ExchangeRates/Ports/IExchangeRateQueries';
import { ExchangeRatesView, viewOf } from '@Contexts/Pricing/Domain/ExchangeRates/ExchangeRatesReadModels';

/** The exchange rates, read by anyone, signed in or not. Until an administrator sets them, `rates` is `{}`. */
export class GetRatesQueryHandler extends QueryHandler<IExchangeRateQueries, object, IResult<ExchangeRatesView>> {
  async execute(_: object, __: ExecutionContext): Promise<IResult<ExchangeRatesView>> {
    return Result.ok(viewOf(await this.queries.rates()));
  }
}
