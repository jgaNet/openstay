import { DonationLedgerEntry } from '@Contexts/Payments/Application/Ports/IDonationLedger';
import { DonationPayment } from '@Contexts/Payments/Domain/DonationPayment/DonationPayment';

/**
 * The movements a paid donation makes for reconciliation: its charge, and its fee when the provider took one, under the donation's
 * reference, as the provider's payment id keys them (feature 80).
 */
export function donationEntries(donation: DonationPayment, at: string): DonationLedgerEntry[] {
  const providerPaymentId = donation.providerPaymentId;
  if (providerPaymentId === null) return [];
  const reference = `donation:${donation.donationId}`;
  const entries: DonationLedgerEntry[] = [
    { fact: `donation-charge:${providerPaymentId}`, at, type: 'charge', reference, amount: donation.amount },
  ];
  if (donation.fee > 0) {
    entries.push({ fact: `donation-fee:${providerPaymentId}`, at, type: 'fee', reference, amount: -donation.fee });
  }
  return entries;
}

/**
 * The movements a month of a monthly donation makes for reconciliation (ADR 139): its charge, and its fee when the provider took one,
 * under the pledge's reference, as the provider's invoice keys them. Each month is a fact of its own; the day sums them.
 */
export function monthlyDonationEntries(
  month: { invoice: string; reference: string; amount: number; fee: number },
  at: string,
): DonationLedgerEntry[] {
  const entries: DonationLedgerEntry[] = [
    { fact: `donation-charge:${month.invoice}`, at, type: 'charge', reference: month.reference, amount: month.amount },
  ];
  if (month.fee > 0) {
    entries.push({
      fact: `donation-fee:${month.invoice}`,
      at,
      type: 'fee',
      reference: month.reference,
      amount: -month.fee,
    });
  }
  return entries;
}
