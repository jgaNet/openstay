import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IDonationPayments } from '@Contexts/Sustainability/Application/Ports/IDonationPayments';
import { toMonthlyView } from '@Contexts/Sustainability/Application/Queries/GetMonthlyDonation/GetMonthlyDonationQueryHandler';
import { IMonthlyDonationQueries } from '@Contexts/Sustainability/Domain/MonthlyDonation/Ports/IMonthlyDonationQueries';
import { MonthlyDonationView } from '@Contexts/Sustainability/Domain/MonthlyDonation/ReadModels';

/** The signed-in account's own monthly donations, the most recently pledged first (ADR 139). */
export class GetMyMonthlyDonationsQueryHandler extends QueryHandler<
  IMonthlyDonationQueries,
  unknown,
  IResult<MonthlyDonationView[]>
> {
  constructor(
    queries: IMonthlyDonationQueries,
    private readonly payments: IDonationPayments,
  ) {
    super(queries);
  }

  async execute(_query: unknown, context: ExecutionContext): Promise<IResult<MonthlyDonationView[]>> {
    const by = requireSignedIn(context, 'Sustainability');
    if (by.isFailure()) return Result.fail(by.error);

    const records = await this.queries.listByAccount(by.data.value);
    const views: MonthlyDonationView[] = [];
    for (const record of records) {
      views.push(toMonthlyView(record, await this.payments.payUrlOfMonthly(record.id)));
    }
    return Result.ok(views);
  }
}
