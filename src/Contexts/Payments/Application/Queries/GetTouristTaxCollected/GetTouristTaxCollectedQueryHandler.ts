import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITouristTaxQueries } from '@Contexts/Payments/Application/Ports/ITouristTaxQueries';
import { CityTaxReadModel } from '@Contexts/Payments/Application/ReadModel/TouristTaxReadModel';
import { TaxMonth, TaxMonthFields } from '@Contexts/Payments/Domain/Ledger/TaxMonth';

/**
 * The signed-in host's tourist tax collected per city over a month, for the stays whose check-in is in it (feature 38). A month that is not
 * a real month is refused; a host sees only the tax of their own bookings.
 */
export class GetTouristTaxCollectedQueryHandler extends QueryHandler<
  ITouristTaxQueries,
  TaxMonthFields,
  IResult<CityTaxReadModel[]>
> {
  async execute(raw: TaxMonthFields, context: ExecutionContext): Promise<IResult<CityTaxReadModel[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return caller;

    const month = TaxMonth.create(raw);
    if (month.isFailure()) return month;

    return Result.ok(await this.queries.collectedFor(caller.data.value, month.data));
  }
}
