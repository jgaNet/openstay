import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IStatementLedger } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { PayoutPaidEvent } from '@Contexts/Payments/Domain/Payout/Events/PayoutEvents';

/** A payout the provider said was paid is on its host's statement, as money leaving it (a line for each booking it paid), at the moment the provider gave. A payout not yet paid, or failed, is no line. */
export class PayoutStatementHandler extends EventHandler<PayoutPaidEvent> {
  constructor(private readonly ledger: IStatementLedger) {
    super();
  }

  async execute(event: PayoutPaidEvent): Promise<IResult<unknown>> {
    const { payoutId, bookings, hostId, at } = event.payload;
    for (const { bookingId, amount } of bookings) {
      const id = bookings.length === 1 ? `payout:${payoutId}` : `payout:${payoutId}:${bookingId}`;
      await this.ledger.record({ id, hostId, bookingId, type: 'payout', amount: -amount, at });
    }
    return Result.ok();
  }
}
