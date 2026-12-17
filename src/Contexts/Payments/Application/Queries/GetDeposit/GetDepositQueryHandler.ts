import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { DepositReadView } from '@Contexts/Payments/Domain/Deposit/DepositReadModels';
import { digestOfDeposit } from '@Contexts/Payments/Domain/Deposit/DepositDigest';
import { IDepositQueries } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositQueries';

export type GetDepositQuery = { bookingId: string };

/**
 * The deposit of an event venue's booking, as its traveller and its host side read it (the event-venues storm): its amount, where it is,
 * the days it is held and released on, why its hold failed and what a damage took. Anyone else, and a booking with none, reads nothing.
 */
export class GetDepositQueryHandler extends QueryHandler<IDepositQueries, GetDepositQuery, IResult<DepositReadView>> {
  constructor(
    queries: IDepositQueries,
    private readonly listingActors: IListingActors,
  ) {
    super(queries);
  }

  async execute({ bookingId }: GetDepositQuery, context: ExecutionContext): Promise<IResult<DepositReadView>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return Result.fail(by.error);

    const found = await this.queries.findByBooking(bookingId);
    const notFound: IResult<DepositReadView> = Result.fail(new NotFoundException('Payments', 'Deposit not found'));
    if (!found) return notFound;
    const { listingId, travellerId, ...view } = found;
    if (travellerId !== by.data.value && !(await this.listingActors.seesListing(listingId, by.data.value)))
      return notFound;
    return Result.ok({ ...view, digest: digestOfDeposit(view) });
  }
}
