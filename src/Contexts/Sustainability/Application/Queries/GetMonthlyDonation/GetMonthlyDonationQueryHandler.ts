import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IDonationPayments } from '@Contexts/Sustainability/Application/Ports/IDonationPayments';
import { IMonthlyDonationQueries } from '@Contexts/Sustainability/Domain/MonthlyDonation/Ports/IMonthlyDonationQueries';
import { MonthlyDonationRecord, MonthlyDonationView } from '@Contexts/Sustainability/Domain/MonthlyDonation/ReadModels';

export type GetMonthlyDonationQuery = { id: string };

/** A monthly donation is read by its donor alone; to anyone else it does not exist (ADR 139). */
export class GetMonthlyDonationQueryHandler extends QueryHandler<
  IMonthlyDonationQueries,
  GetMonthlyDonationQuery,
  IResult<MonthlyDonationView>
> {
  constructor(
    queries: IMonthlyDonationQueries,
    private readonly payments: IDonationPayments,
  ) {
    super(queries);
  }

  async execute({ id }: GetMonthlyDonationQuery, context: ExecutionContext): Promise<IResult<MonthlyDonationView>> {
    const by = requireSignedIn(context, 'Sustainability');
    if (by.isFailure()) return Result.fail(by.error);

    const record = await this.queries.findRecord(id);
    if (!record || record.accountId !== by.data.value) {
      return Result.fail(new NotFoundException('Sustainability', 'Monthly donation not found'));
    }
    return Result.ok(toMonthlyView(record, await this.payments.payUrlOfMonthly(record.id)));
  }
}

/** The monthly donation as its donor reads it: without the account, and with the provider's page of its first month. */
export function toMonthlyView(record: MonthlyDonationRecord, payUrl: string | null): MonthlyDonationView {
  return {
    id: record.id,
    amount: record.amount,
    public: record.public,
    name: record.name,
    status: record.status,
    payUrl,
    monthsPaid: record.monthsPaid,
    createdAt: record.createdAt,
    endedAt: record.endedAt,
  };
}
