import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { ITouristTaxQueries } from '@Contexts/Payments/Application/Ports/ITouristTaxQueries';
import { CityTouristTaxView } from '@Contexts/Payments/Application/ReadModel/TouristTaxView';
import { TouristTaxMonth } from '@Contexts/Payments/Domain/TouristTax/TouristTaxMonth';

/** The month asked for, written YYYY-MM. */
export interface GetTouristTaxCollectedQuery {
  month: string;
}

/**
 * A signed-in host reads the tourist tax it collected per city over a month, for the bookings of its listings, by the check-in of
 * each booking. A booking never paid, or lapsed, counts nothing; a booking cancelled after payment counts what was not refunded of
 * its tax (docs/adr/0040-tourist-tax-collected.md).
 */
export class GetTouristTaxCollectedQueryHandler extends QueryHandler<
  ITouristTaxQueries,
  GetTouristTaxCollectedQuery,
  IResult<CityTouristTaxView[]>
> {
  async execute(
    { month }: GetTouristTaxCollectedQuery,
    context: ExecutionContext,
  ): Promise<IResult<CityTouristTaxView[]>> {
    const caller = requireSignedIn(context, 'Payments');
    if (caller.isFailure()) return Result.fail(caller.error);

    const parsed = TouristTaxMonth.from(month);
    if (parsed.isFailure()) return Result.fail(parsed.error);

    return Result.ok(await this.queries.collectedOf(caller.data.value, { from: parsed.data.from, to: parsed.data.to }));
  }
}
