import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { ITouristTaxLedger } from '@Contexts/Payments/Application/Ports/ITouristTaxLedger';
import { PaymentSucceededEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/**
 * A payment the provider said succeeded collected the tourist tax its booking carried: the tax is on the ledger for the city, the
 * booking's check-in, in the reaction's transaction (docs/adr/0040-tourist-tax-collected.md). A payment with no tax is no line.
 */
export class PaymentTouristTaxHandler extends EventHandler<PaymentSucceededEvent> {
  constructor(private readonly ledger: ITouristTaxLedger) {
    super();
  }

  async execute(event: PaymentSucceededEvent): Promise<IResult<unknown>> {
    const { paymentId, bookingId, hostId, city, checkIn, touristTax } = event.payload;
    if (touristTax > 0) {
      await this.ledger.record({ id: `tax:${paymentId}`, hostId, bookingId, city, checkIn, amount: touristTax });
    }
    return Result.ok();
  }
}
