import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

import { WaiveDepositCommandEvent } from './WaiveDepositCommandEvent';

/**
 * The host of the venue, or a manager of its organisation, keeps the event without the deposit the provider could not hold (the
 * event-venues storm). Who may is asked of Listings through IListingActors; only a hold that failed is waived (DepositHoldNotFailed). The
 * answer is the deposit as it stands.
 */
export class WaiveDepositCommandHandler extends CommandHandler<WaiveDepositCommandEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly listingActors: IListingActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: WaiveDepositCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Payments');
    if (by.isFailure()) return by;

    const deposit = await this.deposits.findByBooking(payload.bookingId);
    if (!deposit) return Result.fail(new NotFoundException('Payments', 'This booking has no deposit'));
    if (!(await this.listingActors.managesListing(deposit.listingId, by.data.value))) {
      return Result.fail(
        new NotAllowedException(
          'Payments',
          'Only the host of the venue, or a manager of its organisation, waives its deposit',
        ),
      );
    }

    const waived = deposit.waiveDeposit(by.data.value, this.clock());
    if (waived.isFailure()) return waived;
    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(deposit, context);
    return Result.ok(deposit.toView());
  }
}
