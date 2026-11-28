import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';

import { TouristTaxEntry } from '@Contexts/Payments/Application/Ports/ITouristTaxLedger';

/**
 * The tourist tax entry a payment makes for the ledger, or null when it makes none (ADR 42). Only a payment the provider says is
 * paid carries tax: a declared one never does (ADR 40). A payment with no city, no host, no check-in or no tax carries none either.
 * The tax is what the booking said it carried when it owed its total, and it is refunded tax first: a refund takes the tax off
 * before the rest, as a cancellation's refund always does (`refundableOf`).
 *
 * A payment that lapsed before the money came in is not collected: its late payment is refunded in full, so it is never counted.
 * A payment collected before a later lapse keeps its entry, and its refunds take the tax off it.
 */
export function touristTaxEntry(payment: Payment): TouristTaxEntry | null {
  if (payment.status !== 'paid') return null;
  if (!payment.city || !payment.hostId || !payment.checkIn || payment.touristTax <= 0) return null;

  return {
    paymentId: payment.id,
    bookingId: payment.bookingId,
    hostId: payment.hostId,
    city: payment.city,
    checkIn: payment.checkIn,
    tax: payment.touristTax,
    refunded: Math.min(payment.touristTax, payment.refunded),
    collected: !payment.lapsed,
  };
}
