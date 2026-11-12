import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock, dayOf } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAdministrators } from '@Contexts/Support/Application/Ports/IAdministrators';
import { IClaimRefunds } from '@Contexts/Support/Application/Ports/IClaimRefunds';
import { IStays } from '@Contexts/Support/Application/Ports/IStays';
import { IClaimQueries } from '@Contexts/Support/Domain/Claim/Ports/IClaimQueries';
import { ClaimDetailView } from '@Contexts/Support/Domain/Claim/ReadModels';

export type GetClaimQuery = { id: string };

/**
 * A claim is read by the traveller, by whoever may read its booking as its host side, and by the administrators; to anyone else it does not
 * exist. It is read with the refund its decision made, as Payments says it (request 72).
 */
export class GetClaimQueryHandler extends QueryHandler<IClaimQueries, GetClaimQuery, IResult<ClaimDetailView>> {
  constructor(
    queries: IClaimQueries,
    private readonly stays: IStays,
    private readonly administrators: IAdministrators,
    private readonly refunds: IClaimRefunds,
    private readonly clock: Clock,
  ) {
    super(queries);
  }

  async execute({ id }: GetClaimQuery, context: ExecutionContext): Promise<IResult<ClaimDetailView>> {
    const by = requireSignedIn(context, 'Support');
    if (by.isFailure()) return Result.fail(by.error);

    const claim = await this.queries.findView(id);
    if (!claim) return Result.fail(new NotFoundException('Support', 'Claim not found'));

    const at = this.clock();
    const stay = await this.stays.findStay(claim.bookingId, by.data.value, dayOf(at), at);
    const admin = await this.administrators.isAdministrator(by.data.value);
    if (!admin && !stay?.mayRead) return Result.fail(new NotFoundException('Support', 'Claim not found'));

    return Result.ok({
      ...claim,
      currency: stay?.currency ?? 'EUR',
      refund: await this.refunds.findByClaim(claim.id),
    });
  }
}
