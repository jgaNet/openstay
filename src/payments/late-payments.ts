import { ProviderError, type PaymentProvider } from './payment-provider';
import type { RefundStore } from './refund-store';

/**
 * Asks the provider to refund, in full, each payment that succeeded for a booking that lapsed, with the booking as the
 * `reference`, and keeps each refund the provider accepts. A refusal, or a provider that does not answer, changes nothing:
 * the next run asks again, with the same idempotency key, so the provider opens one refund however many times it is asked.
 */
export async function refundLatePayments(refunds: RefundStore, provider: PaymentProvider): Promise<void> {
  for (const owed of refunds.due()) {
    try {
      const opened = await provider.refund(owed.paymentId, owed.amount, owed.bookingId, `refund:${owed.paymentId}`);
      refunds.keep({ ...opened, ...owed, createdAt: new Date().toISOString() });
    } catch (error) {
      if (!(error instanceof ProviderError)) {
        throw error;
      }
    }
  }
}
