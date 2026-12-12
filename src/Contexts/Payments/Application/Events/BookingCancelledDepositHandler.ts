import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { releaseAtProvider } from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

/**
 * The anti-corruption reaction to Booking's cancellation of an event venue's booking (the event-venues storm): its deposit is let go of, at
 * the provider when it holds it. A provider's silence leaves it held, for the release sweep on its day; a booking with no deposit, or one
 * already let go of, is nothing to do. It runs in a transaction of its own.
 */
export class BookingCancelledDepositHandler extends EventHandler<BookingCancelledIntegrationEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly provider: IPaymentProvider,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: BookingCancelledIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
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
