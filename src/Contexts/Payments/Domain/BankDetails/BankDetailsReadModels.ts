import { BankDetails } from './BankDetails';

/** A host's bank details as the host reads them: `changedAt` is when the IBAN took its current value. */
export interface BankDetailsView {
  iban: string;
  holder: string;
  changedAt: string;
}

/** The view of the details, as a command answers it. */
export function toBankDetailsView(details: BankDetails): BankDetailsView {
  return { iban: details.iban, holder: details.holder, changedAt: details.ibanChangedAt };
}

/** Why the direct transfer is not offered to a host's travellers: none of the host's listings is verified (ADR 73). */
export type DirectTransferReason = 'no-verified-listing';

/**
 * A host's bank details as the host reads them, with whether their travellers are offered the direct transfer: true when at least one
 * of the host's listings is verified, and the reason when it is not (feature trusted-direct-transfer).
 */
export interface HostBankDetailsView extends BankDetailsView {
  directTransferOffered: boolean;
  directTransferReason: DirectTransferReason | null;
}

/** A booking's payment and the bank details of its host, as the payment instructions read them (ADR 72). */
export interface PaymentInstructionsSource {
  bookingId: string;
  travellerId: string;
  /** The booking's listing, as the payment keeps it; null for a payment that kept none. */
  listingId: string | null;
  /** Whether the booking is confirmed and its payment is still to make: due, with nothing under way, paid or declared. */
  payable: boolean;
  /** The host's details as they are now, or null while the host has none. */
  details: BankDetailsView | null;
}

/** What the traveller who pays reads: where to transfer, and the reference to put on the transfer. */
export interface PaymentInstructionsView {
  iban: string;
  holder: string;
  reference: string;
  changedRecently: boolean;
}

/** An IBAN that took its value less than this long ago is flagged: 7 days, in milliseconds (ADR 72). */
export const RECENT_CHANGE_MS = 168 * 3_600_000;

/** Whether an IBAN that took its value at `changedAt` is a recent change at `now`. */
export function isRecentChange(changedAt: string, now: Date): boolean {
  return now.getTime() - Date.parse(changedAt) < RECENT_CHANGE_MS;
}

/** A proposal as stored, read for the host who made it: the handler of the read derives its status and its digest. */
export interface BankDetailsProposalRecord {
  id: string;
  hostId: string;
  iban: string;
  holder: string;
  proposedAt: string;
  expiresAt: string;
  appliedAt: string | null;
}

/**
 * A proposal of bank details as the host, or the approval page, reads it (ADR 100): the IBAN and the holder in clear, beside the
 * details the host has now, where it stands, and the digest that binds an approval to it.
 */
export interface BankDetailsProposalView {
  id: string;
  iban: string;
  holder: string;
  /** The details the host is paid on now, or null while they have none. */
  current: BankDetailsView | null;
  proposedAt: string;
  expiresAt: string;
  status: 'proposed' | 'applied' | 'expired';
  digest: string;
}
