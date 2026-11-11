import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Support/Application/Ports/IAdministrators';
import { IStays } from '@Contexts/Support/Application/Ports/IStays';
import { IClaimQueries } from '@Contexts/Support/Domain/Claim/Ports/IClaimQueries';
import { ClaimView } from '@Contexts/Support/Domain/Claim/ReadModels';

export type GetBookingClaimsQuery = { bookingId: string };

/** The booking's claims, oldest first, for whoever reads the booking and for the administrators; a booking nobody reads does not exist for them. */
export class GetBookingClaimsQueryHandler extends QueryHandler<
  IClaimQueries,
  GetBookingClaimsQuery,
  IResult<ClaimView[]>
> {
  constructor(
    queries: IClaimQueries,
    private readonly stays: IStays,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ bookingId }: GetBookingClaimsQuery, context: ExecutionContext): Promise<IResult<ClaimView[]>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return Result.fail(by.error);

    const at = this.clock();
    const stay = await this.stays.findStay(bookingId, by.data.value, dayOf(at), at);
    if (!stay) return Result.fail(new NotFoundException('Support', 'Booking not found'));
    const admin = await this.administrators.isAdministrator(by.data.value);
    if (!stay.mayRead && !admin) return Result.fail(new NotFoundException('Support', 'Booking not found'));

    return Result.ok(await this.queries.listByBooking(bookingId));
  }
}
