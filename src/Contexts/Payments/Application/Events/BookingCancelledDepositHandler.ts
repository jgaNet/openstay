import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { BookingCancelledIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';
import { Clock } from '@SharedKernel/Application/Clock';

import { ReleaseAsked, askRelease, releaseAsAsked } from '@Contexts/Payments/Application/DepositHolds';
import { IPaymentProvider } from '@Contexts/Payments/Application/Ports/IPaymentProvider';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

/**
 * The anti-corruption reaction to Booking's cancellation of an event venue's booking (the event-venues storm): its deposit is let go of, at
 * the provider when it holds it. A provider's silence leaves it held, for the release sweep on its day; a booking with no deposit, or one
 * already let go of, is nothing to do. It runs in a transaction of its own.
 *
 * The provider is asked to release the hold before that transaction opens (ADR 205); the transaction lets go of the deposit only when the
 * hold it would release now is the one released. A deposit held, or created, in between is a conflict: the fact is tried again from the
 * outbox, and the hold it has then is released — letting go of it without would leave the traveller's card held, and no sweep comes
 * for a deposit let go of.
 */
export class BookingCancelledDepositHandler extends EventHandler<BookingCancelledIntegrationEvent> {
  constructor(
    private readonly deposits: IDepositRepository,
    private readonly provider: IPaymentProvider,
    private readonly clock: Clock,
  ) {
    super();
  }

  /** The release asked for the booking's deposit; null when it has none. */
  protected override async ask(event: BookingCancelledIntegrationEvent): Promise<IResult<ReleaseAsked | null>> {
    const deposit = await this.deposits.findByBooking(event.payload.bookingId);
    return Result.ok(deposit ? await askRelease(deposit, this.provider) : null);
  }

  async execute(event: BookingCancelledIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const deposit = await this.deposits.findByBooking(event.payload.bookingId);
    if (!deposit) return Result.ok();

    const asked = await this.answerOf<ReleaseAsked | null>(event, context);
    if (asked.isFailure()) return asked;
    const released = releaseAsAsked(deposit, asked.data ?? undefined);
    if (!released) {
      return Result.fail(
        new ConcurrencyConflictException('Payments', 'The deposit changed while its hold was released', {
          bookingId: deposit.bookingId,
        }),
      );
    }
    if (released.isFailure()) return Result.ok();
    const letGo = deposit.letGoOfHold(this.clock());
    if (letGo.isFailure()) return Result.ok();
    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    publishDomainEvents(deposit, context);
    return Result.ok();
  }
}
