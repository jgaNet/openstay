import { IPaymentCounts } from '@Contexts/Backoffice/Application/Ports/IPaymentCounts';
import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';

/** Answers the failed payments and the held payouts from Payments' read model. */
export class PaymentsPaymentCounts implements IPaymentCounts {
  constructor(private readonly payments: IPaymentQueries) {}

  failedBetween(from: string, to: string): Promise<number> {
    return this.payments.countFailedBetween(from, to);
  }

  heldOn(day: string): Promise<number> {
    return this.payments.countHeldPayouts(day);
  }
}
