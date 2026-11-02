import { ProviderError, type PaymentProvider } from './payment-provider';
import type { RefundStore } from './refund-store';

/**
 * Asks the provider to refund each payment that is owed money back (see the refund store): the whole payment of a lapsed
 * booking, or the refundable amount of a cancelled one, less what is refunded already. Each refund the provider accepts is
 * kept as pending, until the provider says how it went.
 *
 * A refusal, or a provider that does not answer, changes nothing, and the next run asks again with the same idempotency
 * key, so the provider opens one refund however many times it is asked. A refund that failed is asked again with a key of
 * its own, since the provider would answer the failed one again for the same key.
 */
export async function refundOwedPayments(refunds: RefundStore, provider: PaymentProvider): Promise<void> {
  for (const owed of refunds.owed()) {
    const key = owed.attempts === 0 ? `refund:${owed.paymentId}` : `refund:${owed.paymentId}:${owed.attempts}`;
    try {
      const opened = await provider.refund(owed.paymentId, owed.amount, owed.bookingId, key);
      refunds.keep({
        id: opened.id,
        paymentId: owed.paymentId,
        bookingId: owed.bookingId,
        amount: owed.amount,
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      if (!(error instanceof ProviderError)) {
        throw error;
      }
    }
  }
}
