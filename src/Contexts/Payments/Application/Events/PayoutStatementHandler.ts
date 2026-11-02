import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IStatementLedger } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { PayoutPaidEvent } from '@Contexts/Payments/Domain/Payout/Events/PayoutEvents';

/** A payout the provider said was paid is on its host's statement, as money leaving it, at the moment the provider gave. A payout not yet paid, or failed, is no line. */
export class PayoutStatementHandler extends EventHandler<PayoutPaidEvent> {
  constructor(private readonly ledger: IStatementLedger) {
    super();
  }

  async execute(event: PayoutPaidEvent): Promise<IResult<unknown>> {
    const { payoutId, bookingId, hostId, amount, at } = event.payload;
    await this.ledger.record({ id: `payout:${payoutId}`, hostId, bookingId, type: 'payout', amount: -amount, at });
    return Result.ok();
  }
}
