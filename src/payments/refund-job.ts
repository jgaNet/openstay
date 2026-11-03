import { ProviderError, type PaymentProvider } from './payment-provider';
import type { RefundStore } from './refund-store';

/**
 * Asks the provider to refund what is owed back: each payment owed by a cancellation or a lapse (the whole payment of a
 * lapsed booking, or the refundable amount of a cancelled one, less what is refunded already), and each refund a host
 * asked for that the provider has not taken. Each refund the provider accepts is kept as pending, until the provider says
 * how it went.
 *
 * A refusal, or a provider that does not answer, changes nothing, and the next run asks again with the same idempotency
 * key, so the provider opens one refund however many times it is asked. A refund that failed is asked again with a key of
 * its own, since the provider would answer the failed one again for the same key.
 */
export async function refundOwedPayments(refunds: RefundStore, provider: PaymentProvider): Promise<void> {
  for (const owed of await refunds.owed()) {
    const key = owed.attempts === 0 ? `refund:${owed.paymentId}` : `refund:${owed.paymentId}:${owed.attempts}`;
    try {
      const opened = await provider.refund(owed.paymentId, owed.amount, owed.bookingId, key);
      await refunds.keep({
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
  for (const owed of await refunds.hostOwed()) {
    const key = owed.attempts === 0 ? `host-refund:${owed.id}` : `host-refund:${owed.id}:${owed.attempts}`;
    try {
      const opened = await provider.refund(owed.paymentId, owed.amount, owed.bookingId, key);
      await refunds.keep({
        id: opened.id,
        paymentId: owed.paymentId,
        bookingId: owed.bookingId,
        amount: owed.amount,
        createdAt: new Date().toISOString(),
        hostRefundId: owed.id,
      });
    } catch (error) {
      if (!(error instanceof ProviderError)) {
        throw error;
      }
    }
  }
}
