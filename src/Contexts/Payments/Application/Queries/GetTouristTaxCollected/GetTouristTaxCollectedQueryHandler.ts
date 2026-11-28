import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';
import { NotAHost } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';
import { ITouristTaxQueries } from '@Contexts/Payments/Domain/TouristTax/Ports/ITouristTaxQueries';
import { CityTouristTax } from '@Contexts/Payments/Domain/TouristTax/TouristTaxReadModels';
import { TouristTaxMonth } from '@Contexts/Payments/Domain/TouristTax/TouristTaxMonth';

export type GetTouristTaxCollectedQuery = { month: unknown };

/**
 * A host reads the tourist tax they collected per city in a month: the tax of the stays of their listings that check in that month,
 * less what was refunded of it (ADR 42). Only a host has one, so any other caller is refused as a non-host is for statements (ADR 39).
 */
export class GetTouristTaxCollectedQueryHandler extends QueryHandler<
  ITouristTaxQueries,
  GetTouristTaxCollectedQuery,
  IResult<CityTouristTax[]>
> {
  constructor(
    queries: ITouristTaxQueries,
    private readonly hosts: IHosts,
  ) {
    super(queries);
  }

  async execute(query: GetTouristTaxCollectedQuery, context: ExecutionContext): Promise<IResult<CityTouristTax[]>> {
    const hostId = requireSignedIn(context, 'Payments');
    if (hostId.isFailure()) return Result.fail(hostId.error);

    if (!(await this.hosts.isHost(hostId.data.value))) return Result.fail(new NotAHost());

    const month = TouristTaxMonth.create(query.month);
    if (month.isFailure()) return Result.fail(month.error);

    return Result.ok(await this.queries.collectedByCity(hostId.data.value, month.data));
  }
}
