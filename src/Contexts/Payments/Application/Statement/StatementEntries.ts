import { StatementEntry } from '@Contexts/Payments/Application/Ports/IStatementLedger';
import { Payment, PaymentRefund } from '@Contexts/Payments/Domain/Payment/Payment';
import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/**
 * The moment a webhook says something happened: the provider's `created`, in seconds, as an instant. A webhook without a usable time
 * is taken as applied now, the one moment Akoste knows (ADR 39).
 */
export function providerMoment(created: unknown, now: Date): Date {
  const moment = typeof created === 'number' ? new Date(created * 1000) : new Date(NaN);
  return Number.isNaN(moment.getTime()) ? now : moment;
}

/**
 * The lines a payment the provider said succeeded adds: the charge, then the provider's fee for it when it took one, both at the
 * moment the provider said so. A payment with no host, or none of the provider's, has no line (ADR 39).
 */
export function paymentEntries(payment: Payment, at: string): StatementEntry[] {
  const { hostId, bookingId, providerPaymentId, amount, fee } = payment;
  if (hostId === null || providerPaymentId === null) return [];

  const { currency } = payment;
  const entries: StatementEntry[] = [
    { fact: `charge:${providerPaymentId}`, hostId, at, type: 'charge', bookingId, currency, amount },
  ];
  if (fee > 0) {
    entries.push({ fact: `fee:${providerPaymentId}`, hostId, at, type: 'fee', bookingId, currency, amount: -fee });
  }
  return entries;
}

/** The line a refund the provider made adds, out of the host's money, once the refund reads `refunded` (ADR 39). */
export function refundEntries(payment: Payment, providerRefundId: unknown, at: string): StatementEntry[] {
  const refund: PaymentRefund | undefined = payment.refunds.find(
    r => r.status === 'refunded' && r.providerRefundId === providerRefundId,
  );
  if (!refund || payment.hostId === null || typeof providerRefundId !== 'string') return [];

  return [
    {
      fact: `refund:${providerRefundId}`,
      hostId: payment.hostId,
      at,
      type: 'refund',
      bookingId: payment.bookingId,
      currency: payment.currency,
      amount: -refund.amount,
    },
  ];
}

/**
 * The line a dispute the provider said was lost adds, out of the host's money, at the moment the provider said so: the disputed amount,
 * whether the host was paid for the booking or not (ADR 43). A payment with no host, or a dispute with no id or amount, has no line.
 */
export function disputeEntries(
  payment: Payment,
  providerDisputeId: unknown,
  amount: unknown,
  at: string,
): StatementEntry[] {
  if (payment.hostId === null || typeof providerDisputeId !== 'string') return [];
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) return [];

  return [
    {
      fact: `dispute:${providerDisputeId}`,
      hostId: payment.hostId,
      at,
      type: 'dispute',
      bookingId: payment.bookingId,
      currency: payment.currency,
      amount: -amount,
    },
  ];
}

/**
 * The lines a payout the provider said paid adds, out of the host's money, at the moment the provider said so (ADR 39): one per booking
 * the payout pays, with what of it is paid, under the provider's reference for the payout, so that a weekly payout reconciles as one
 * movement while the host's statement still reads each booking (ADR 49). What the payout deducted of what the host owed (ADR 161) moved
 * no money: it is taken off the bookings' lines in their order, so that the lines add up to what the provider paid, and a booking left
 * with nothing paid has no line.
 */
export function payoutEntries(payout: Payout, at: string): StatementEntry[] {
  const { hostId, reference, bookings, providerPayoutId, currency, deducted } = payout.toSnapshot();
  if (providerPayoutId === null) return [];

  let left = deducted;
  const paid = bookings.map(({ bookingId, amount }) => {
    const taken = Math.min(left, amount);
    left -= taken;
    return { bookingId, amount: amount - taken };
  });
  return paid
    .filter(({ amount }) => amount > 0)
    .map(({ bookingId, amount }) => ({
      fact: `payout:${providerPayoutId}:${bookingId}`,
      hostId,
      at,
      type: 'payout',
      bookingId,
      currency,
      reference,
      amount: -amount,
    }));
}
