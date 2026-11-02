import { EventHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IStatementLedger } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { PaymentSucceededEvent } from '@Contexts/Payments/Domain/Payment/Events/PaymentEvents';

/**
 * A payment the provider said succeeded is on its host's statement twice: the charge, the whole of it, and the provider's fee for it,
 * a fee of nothing being no line. Written in the reaction's transaction, from the provider's word, at the moment it gave
 * (docs/adr/0037-the-host-statement.md).
 */
export class PaymentStatementHandler extends EventHandler<PaymentSucceededEvent> {
  constructor(private readonly ledger: IStatementLedger) {
    super();
  }

  async execute(event: PaymentSucceededEvent): Promise<IResult<unknown>> {
    const { paymentId, bookingId, hostId, amount, fee, at } = event.payload;
    await this.ledger.record({ id: `charge:${paymentId}`, hostId, bookingId, type: 'charge', amount, at });
    if (fee > 0) await this.ledger.record({ id: `fee:${paymentId}`, hostId, bookingId, type: 'fee', amount: -fee, at });
    return Result.ok();
  }
}
