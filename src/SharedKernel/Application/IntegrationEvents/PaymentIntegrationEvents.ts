import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** A booking's payment was made at the provider: the booking is paid, and its status does not change (ADR 32). */
export interface BookingPaidPayload {
  bookingId: string;
}

/** Published by Payments in its own words; Booking keeps "paid" as a fact of its own from it. */
export class BookingPaidIntegrationEvent extends IntegrationEvent<BookingPaidPayload> {}

/**
 * A host declared the booking paid directly, outside Akoste: Booking keeps "paid" as a fact of its own, so that the lapse stops, as
 * for BookingPaid. The payment is never verified by Akoste, and the booking's status does not change (ADR 40).
 */
export class BookingDeclaredPaidIntegrationEvent extends IntegrationEvent<BookingPaidPayload> {}

/**
 * The traveller sent a proof of a direct transfer for a booking whose payment was due (feature 73). The proof is the traveller's word,
 * never verified; Booking holds the lapse while the host side checks (the lapse stays Booking's own rule).
 */
export interface TransferProofSentPayload {
  /** The proof's own id, born in Payments: the thing this event announces. */
  proofId: string;
  bookingId: string;
  /** When the proof was sent, ISO 8601, on Akoste's clock. */
  sentAt: string;
}

/** Published by Payments when a traveller sent a proof of transfer: Booking holds the booking's lapse. */
export class TransferProofSentIntegrationEvent extends IntegrationEvent<TransferProofSentPayload> {}

/**
 * The host side contested a proof of transfer: the payment is due again under its original dueBy, and the lapse resumes — a booking
 * whose dueBy has passed lapses at the next sweep (feature 73).
 */
export interface TransferContestedPayload {
  /** The contested proof's id. */
  proofId: string;
  bookingId: string;
  /** The host side's reason, 1 to 500 characters. */
  reason: string;
  /** When it was contested, ISO 8601, on Akoste's clock. */
  contestedAt: string;
}

/** Published by Payments when the host side contested a proof of transfer: Booking resumes the booking's lapse. */
export class TransferContestedIntegrationEvent extends IntegrationEvent<TransferContestedPayload> {}

/**
 * The traveller started paying a booking at the provider, through Akoste (ADR 34, ADR 76): the payment is under way, and Booking holds
 * the booking's lapse until the provider says it succeeded or failed, when it was started before the booking's deadline.
 */
export interface BookingPaymentStartedPayload {
  /** The payment's id, born in Payments: what holds the lapse. */
  paymentId: string;
  bookingId: string;
  /** When the payment was started, ISO 8601, on Akoste's clock. */
  startedAt: string;
}

/** Published by Payments when a booking's payment is under way at the provider: Booking holds the booking's lapse. */
export class BookingPaymentStartedIntegrationEvent extends IntegrationEvent<BookingPaymentStartedPayload> {}

/**
 * The provider said the payment under way failed, or the traveller left its page until it expired: the payment is due again, and the
 * lapse resumes under the booking's original deadline — a booking whose deadline has passed lapses at the next sweep.
 */
export interface BookingPaymentFailedPayload {
  /** The payment's id, as BookingPaymentStarted gave it. */
  paymentId: string;
  bookingId: string;
  /** When Payments heard of the failure, ISO 8601, on Akoste's clock. */
  failedAt: string;
}

/** Published by Payments when a booking's payment under way failed: Booking resumes the booking's lapse. */
export class BookingPaymentFailedIntegrationEvent extends IntegrationEvent<BookingPaymentFailedPayload> {}

/**
 * A donation was paid at the provider (feature 80). `donationId` is the id the donation was born with in Sustainability: the thing this
 * event announces. `fee` is the provider's fee, which Sustainability shows once paid; a donation is never a booking's money.
 */
export interface DonationPaidPayload {
  donationId: string;
  /** The donated amount, in cents. */
  amount: number;
  /** The provider's fee, in cents; 0 when the provider gave none. */
  fee: number;
}

/** Published by Payments once the provider says a donation's payment succeeded; Sustainability makes it `paid`, and `paid` is final. */
export class DonationPaidIntegrationEvent extends IntegrationEvent<DonationPaidPayload> {}

/** A donation's payment failed at the provider: the donor may give again, with a new donation (feature 80). */
export interface DonationFailedPayload {
  donationId: string;
  /** The provider's reason, as it gave it, or `unknown`. */
  reason: string;
}

/** Published by Payments once the provider says a donation's payment failed; Sustainability makes it `failed`. */
export class DonationFailedIntegrationEvent extends IntegrationEvent<DonationFailedPayload> {}

/**
 * The provider took one month of a monthly donation (ADR 139). `monthlyDonationId` is the id Sustainability born the pledge with;
 * `chargeId` is the provider's id for that month's charge, the same however often it is said, so Sustainability counts it once. `amount`
 * is what was taken, in cents, and `fee` the provider's fee on it, 0 when it gave none. Each charge is one donation, received paid.
 */
export interface MonthlyDonationChargedPayload {
  monthlyDonationId: string;
  chargeId: string;
  amount: number;
  fee: number;
}

/** Published by Payments once per charge the provider says it took of a monthly donation; Sustainability records it as a donation. */
export class MonthlyDonationChargedIntegrationEvent extends IntegrationEvent<MonthlyDonationChargedPayload> {}

/**
 * The provider gave up a monthly donation it could not take a month of (ADR 139): no month is taken any more. A subscription Akoste
 * ended at its donor's word does not lapse.
 */
export interface MonthlyDonationLapsedPayload {
  monthlyDonationId: string;
  /** The provider's reason, as it gave it, or `unknown`. */
  reason: string;
}

/** Published by Payments once the provider ends a monthly donation's subscription that nobody stopped; Sustainability marks it lapsed. */
export class MonthlyDonationLapsedIntegrationEvent extends IntegrationEvent<MonthlyDonationLapsedPayload> {}

/**
 * The IBAN a host is paid on directly changed, set for the first time included (ADR 156): travellers who pay by transfer now pay to it,
 * so the host is told at once, whoever changed it — a stolen session would otherwise move the money unseen. `changeId` is the change's
 * own id, born in Payments: the thing this event announces, told once. `ibanEnding` is the new IBAN's last four characters, never more;
 * `changedAt` is when it changed, ISO 8601, on Akoste's clock. Delivery is at least once.
 */
export interface BankDetailsChangedPayload {
  changeId: string;
  /** The host whose IBAN changed, who is told. */
  hostId: string;
  ibanEnding: string;
  changedAt: string;
}

/** Published by Payments when a host's IBAN changed: Notifications tells the host, by email and push. */
export class BankDetailsChangedIntegrationEvent extends IntegrationEvent<BankDetailsChangedPayload> {}

/**
 * A refund made after a booking's payout was opened is owed back by the host (ADR 161): the traveller was refunded from Akoste's balance,
 * and the host's next payouts in `currency` are reduced by `amount`, in its minor unit. `movementId` is the debt's movement, born in
 * Payments: the thing this event announces, told once. `owed` is what the host owes in the currency once it is counted; `incurredAt` is
 * when, ISO 8601. Delivery is at least once.
 */
export interface HostDebtIncurredPayload {
  movementId: string;
  /** The host who owes it, who is told. */
  hostId: string;
  bookingId: string;
  amount: number;
  currency: string;
  owed: number;
  incurredAt: string;
}

/** Published by Payments when a host owes a refund made after their payout: Notifications tells the host, by email. */
export class HostDebtIncurredIntegrationEvent extends IntegrationEvent<HostDebtIncurredPayload> {}
