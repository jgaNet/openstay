import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IDonationPayments } from '@Contexts/Sustainability/Application/Ports/IDonationPayments';
import { IDonationQueries } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationQueries';
import { DonationRecord, DonationView } from '@Contexts/Sustainability/Domain/Donation/ReadModels';

export type GetDonationQuery = { id: string };

/** A donation is read by its donor alone; to anyone else it does not exist (request 80). */
export class GetDonationQueryHandler extends QueryHandler<IDonationQueries, GetDonationQuery, IResult<DonationView>> {
  constructor(
    queries: IDonationQueries,
    private readonly payments: IDonationPayments,
  ) {
    super(queries);
  }

  async execute({ id }: GetDonationQuery, context: ExecutionContext): Promise<IResult<DonationView>> {
    const by = requireSignedIn(context, 'Sustainability');
    if (by.isFailure()) return Result.fail(by.error);

    const record = await this.queries.findRecord(id);
    if (!record || record.accountId !== by.data.value) {
      return Result.fail(new NotFoundException('Sustainability', 'Donation not found'));
    }
    return Result.ok(toView(record, await this.payments.payUrlOf(record.id)));
  }
}

/** The donation as its donor reads it: without the account, and with the provider's page. */
export function toView(record: DonationRecord, payUrl: string | null): DonationView {
  return {
    id: record.id,
    amount: record.amount,
    bookingId: record.bookingId,
    public: record.public,
    name: record.name,
    status: record.status,
    payUrl,
    fee: record.fee,
    monthlyDonationId: record.monthlyDonationId,
  };
}
