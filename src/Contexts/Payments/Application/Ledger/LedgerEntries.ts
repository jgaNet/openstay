import { LedgerEntry, TouristTaxLine } from '@Contexts/Payments/Application/Ports/ILedger';
import { Payment } from '@Contexts/Payments/Domain/Payment/Payment';
import { Refund } from '@Contexts/Payments/Domain/Payment/Refund';
import { Payout } from '@Contexts/Payments/Domain/Payout/Payout';

/** The provider's `created` (epoch seconds) as the ISO time a statement shows (feature 35). */
export function providerTime(createdSeconds: number): string {
  return new Date(createdSeconds * 1000).toISOString();
}

/**
 * The lines a paid payment makes: the charge, and the provider's fee for it when the fee is not zero. A payment stored before its host was
 * kept has no host to show it to, so it makes no line (ADR 37, feature 35).
 */
export function paidEntries(payment: Payment, at: string, eventId: string): LedgerEntry[] {
  if (payment.hostId === null) return [];
  const line = { hostId: payment.hostId, bookingId: payment.bookingId, at, eventId };
  const entries: LedgerEntry[] = [{ ...line, type: 'charge', amount: payment.amount }];
  if (payment.fee > 0) entries.push({ ...line, type: 'fee', amount: -payment.fee });
  return entries;
}

/** The line a refund the provider confirmed makes: money going back to the traveller, so negative for the host (feature 35). */
export function refundEntries(payment: Payment, refund: Refund, at: string, eventId: string): LedgerEntry[] {
  if (payment.hostId === null) return [];
  return [
    { hostId: payment.hostId, bookingId: payment.bookingId, type: 'refund', amount: -refund.amount, at, eventId },
  ];
}

/** The line a payout the provider paid makes: money leaving OpenStay for the host, so negative for the host (feature 35). */
export function payoutEntries(payout: Payout, at: string, eventId: string): LedgerEntry[] {
  return [{ hostId: payout.hostId, bookingId: payout.bookingId, type: 'payout', amount: -payout.amount, at, eventId }];
}

/**
 * The tourist tax a payment the provider confirmed collects for its city, once: none when the booking is lapsed or cancelled, when the
 * payment was stored before its host, city or tax were kept, or when the tax is zero (feature 38).
 */
export function touristTaxLines(payment: Payment): TouristTaxLine[] {
  const { hostId, city, touristTax, checkIn } = payment;
  if (hostId === null || city === null || touristTax === null || touristTax <= 0 || checkIn === null) return [];
  if (!payment.touristTaxCollected) return [];
  return [{ hostId, bookingId: payment.bookingId, city, checkIn, amount: touristTax }];
}
