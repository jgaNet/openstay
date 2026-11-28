import { IPaymentQueries } from '@Contexts/Payments/Domain/Payment/Ports/IPaymentQueries';
import { IClaimRefunds } from '@Contexts/Support/Application/Ports/IClaimRefunds';
import { ClaimRefundView } from '@Contexts/Support/Domain/Claim/ReadModels';

/**
 * Answers Support's `IClaimRefunds` from Payments' read model (request 72, ADR 75): Support owns the question and what the claim shows,
 * Payments owns the refund and says whether a claim has one. This is the only place Payments' read model is read for Support, as Booking
 * reads it for its payment status (ADR 32).
 */
export class PaymentsClaimRefunds implements IClaimRefunds {
  constructor(private readonly payments: IPaymentQueries) {}

  async findByClaim(claimId: string): Promise<ClaimRefundView | null> {
    const refund = await this.payments.findClaimRefund(claimId);
    return refund ? { amount: refund.amount, currency: refund.currency, status: refund.status } : null;
  }
}
