import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { BookingAcceptedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { Deposit } from '@Contexts/Payments/Domain/Deposit/Deposit';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

/**
 * The anti-corruption reaction to Booking's word that a request at an event venue that asks a deposit was accepted (the event-venues
 * storm): the deposit is asked, to be held on the traveller's card the day before the event. A booking with no deposit asks none; the same
 * word heard twice asks one. It runs in a transaction of its own.
 */
export class BookingAcceptedDepositHandler extends EventHandler<BookingAcceptedIntegrationEvent> {
  constructor(private readonly deposits: IDepositRepository) {
    super();
  }

  async execute(event: BookingAcceptedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { bookingId, listingId, travellerId, hostId, checkIn, checkOut, currency, deposit: amount } = event.payload;
    if (!amount || amount <= 0) return Result.ok();
    if (await this.deposits.findByBooking(bookingId)) return Result.ok();

    const requested = Deposit.requestDeposit({
      bookingId,
      listingId,
      travellerId,
      hostId,
      amount,
      currency: currency ?? 'EUR',
      startsOn: checkIn,
      endsOn: checkOut,
    });
    if (requested.isFailure()) return requested;
    const deposit = requested.data;
    if (!deposit) return Result.ok();

    const saved = await this.deposits.save(deposit);
    if (saved.isFailure()) return saved;
    publishDomainEvents(deposit, context);
    return Result.ok();
  }
}
