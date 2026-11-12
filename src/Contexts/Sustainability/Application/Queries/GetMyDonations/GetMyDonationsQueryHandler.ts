import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IDonationPayments } from '@Contexts/Sustainability/Application/Ports/IDonationPayments';
import { toView } from '@Contexts/Sustainability/Application/Queries/GetDonation/GetDonationQueryHandler';
import { IDonationQueries } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationQueries';
import { DonationView } from '@Contexts/Sustainability/Domain/Donation/ReadModels';

/** The signed-in account's own donations, the most recently pledged first (request 80). */
export class GetMyDonationsQueryHandler extends QueryHandler<IDonationQueries, unknown, IResult<DonationView[]>> {
  constructor(
    queries: IDonationQueries,
    private readonly payments: IDonationPayments,
  ) {
    super(queries);
  }

  async execute(_query: unknown, context: ExecutionContext): Promise<IResult<DonationView[]>> {
    const by = requireSignedIn(context, 'Sustainability');
    if (by.isFailure()) return Result.fail(by.error);

    const records = await this.queries.listByAccount(by.data.value);
    const views: DonationView[] = [];
    for (const record of records) {
      views.push(toView(record, await this.payments.payUrlOf(record.id)));
    }
    return Result.ok(views);
  }
}
