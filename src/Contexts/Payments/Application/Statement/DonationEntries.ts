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
