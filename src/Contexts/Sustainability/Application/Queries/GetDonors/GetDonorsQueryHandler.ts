import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IDonationQueries } from '@Contexts/Sustainability/Domain/Donation/Ports/IDonationQueries';
import { DonationMonth } from '@Contexts/Sustainability/Domain/Donation/DonationMonth';
import { DonorView } from '@Contexts/Sustainability/Domain/Donation/ReadModels';

export type GetDonorsQuery = { month: unknown };

/**
 * Anyone reads a month's public donors (request 81): the public donations paid in the month, by the time the provider's word that they were
 * paid was learned, each with its name and its amount, the largest first. Search and every listing know nothing of them.
 */
export class GetDonorsQueryHandler extends QueryHandler<IDonationQueries, GetDonorsQuery, IResult<DonorView[]>> {
  async execute(query: GetDonorsQuery, _context: ExecutionContext): Promise<IResult<DonorView[]>> {
    const month = DonationMonth.create(query.month);
    if (month.isFailure()) return Result.fail(month.error);

    return Result.ok(await this.queries.listPublicPaidDonors(month.data.from, month.data.to));
  }
}
