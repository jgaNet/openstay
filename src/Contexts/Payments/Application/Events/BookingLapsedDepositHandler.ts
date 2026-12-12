import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingLapsedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { releaseAtProvider } from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

/**
 * The anti-corruption reaction to Booking's word that an event venue's booking lapsed unpaid (the event-venues storm): there is no event,
 * so its deposit is let go of, as a cancellation lets it go. A provider's silence leaves it held, for the release sweep on its day. It runs
 * in a transaction of its own.
 */
export class BookingLapsedDepositHandler extends EventHandler<BookingLapsedIntegrationEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly provider: IPaymentProvider,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingLapsedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const deposit = await this.deposits.findByBooking(event.payload.bookingId);
    if (!deposit) return Result.ok();

    const released = await releaseAtProvider(deposit, this.provider);
    if (released.isFailure()) return Result.ok();
    const letGo = deposit.letGoOfHold(this.clock());
    if (letGo.isFailure()) return Result.ok();
    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    publishDomainEvents(deposit, context);
    return Result.ok();
  }
}
