import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ITouristTaxLedger } from '@Contexts/Payments/Application/Ports/ITouristTaxLedger';
import { RefundSucceededEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/**
 * A refund the provider said succeeded gave back the tourist tax of its booking, when it was a cancellation's or a lapse's: the tax
 * leaves the ledger for the city, the booking's check-in. Only what the provider refunded is given back, never what is owed
 * (docs/adr/0040-tourist-tax-collected.md). A refund with no tax in it is no line.
 */
export class RefundTouristTaxHandler extends EventHandler<RefundSucceededEvent> {
  constructor(private readonly ledger: ITouristTaxLedger) {
    super();
  }

  async execute(event: RefundSucceededEvent): Promise<IResult<unknown>> {
    const { refundId, bookingId, hostId, city, checkIn, taxRefunded } = event.payload;
    if (taxRefunded > 0) {
      await this.ledger.record({
        id: `tax-refund:${refundId}`,
        hostId,
        bookingId,
        city,
        checkIn,
        amount: -taxRefunded,
      });
    }
    return Result.ok();
  }
}
