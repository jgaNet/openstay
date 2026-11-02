import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IStatementLedger } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { RefundSucceededEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/** A refund the provider said succeeded is on its host's statement, as money leaving it, at the moment the provider gave. A refund not yet succeeded is no line. */
export class RefundStatementHandler extends EventHandler<RefundSucceededEvent> {
  constructor(private readonly ledger: IStatementLedger) {
    super();
  }

  async execute(event: RefundSucceededEvent): Promise<IResult<unknown>> {
    const { refundId, bookingId, hostId, refundAmount, at } = event.payload;
    await this.ledger.record({
      id: `refund:${refundId}`,
      hostId,
      bookingId,
      type: 'refund',
      amount: -refundAmount,
      at,
    });
    return Result.ok();
  }
}
