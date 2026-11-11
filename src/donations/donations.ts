import { randomUUID } from 'node:crypto';
import { clockIso } from '../clock';
import type { Database } from '../database';
import type { Bookings } from '../bookings/bookings';
import { Refusal } from '../errors';
import type { PaymentProvider } from '../payments/provider';

/** The least a donation may be, in cents. */
export const MIN_DONATION = 100;

/** The most a donation may be, in cents: what the amount column holds. */
export const MAX_DONATION = 2_147_483_647;

/** The longest name a public donation may carry, in characters (code points). */
export const MAX_DONATION_NAME = 100;

/** A donation's status: `pending` until the provider says it is paid or failed. `paid` and `failed` are final. */
export const DONATION_STATUSES = ['pending', 'paid', 'failed'] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];

/** What a donor gives: the amount in cents, and optionally a booking of their own, whether the donation is public, and its name. */
export interface DonationInput {
  amount: number;
  bookingId?: string | null;
  public?: boolean;
  name?: string | null;
}

/** A donation as its donor reads it. `fee` is 0 until it is paid; `bookingId` and `name` are `null` when none was given. */
export interface Donation {
  id: string;
  amount: number;
  bookingId: string | null;
  public: boolean;
  name: string | null;
  status: DonationStatus;
  payUrl: string;
  fee: number;
}

/** A public donation as the donor list shows it: its name and its amount in cents, and nothing else. */
export interface Donor {
  name: string;
  amount: number;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

interface Row {
  id: string;
  booking_id: string | null;
  amount: number;
  is_public: boolean;
  name: string | null;
  status: DonationStatus;
  pay_url: string;
  fee: number;
}

/**
 * The movements of donations, for reconciliation only: a paid donation's charge and its fee, under the reference the provider was
 * given (`donation:<id>`). Donations are not in `MOVEMENTS`, so no host's statement, earnings or tourist tax lists them.
 */
export const DONATION_MOVEMENTS = `
  SELECT COALESCE(d.settled_at, d.created_at) AS at, 'charge' AS type, 'donation:' || d.id AS reference, 'EUR' AS currency,
         d.amount AS amount
    FROM donations d
   WHERE d.status = 'paid'
  UNION ALL
  SELECT COALESCE(d.settled_at, d.created_at) AS at, 'fee' AS type, 'donation:' || d.id AS reference, 'EUR' AS currency,
         -d.fee AS amount
    FROM donations d
   WHERE d.status = 'paid' AND d.fee > 0
`;

/** Checks a public donation's name: 1 to 100 characters, not only spaces. It is kept as given. */
function publicNameOf(name: string | null | undefined): string {
  const text = name ?? '';
  const length = [...text].length;
  if (length < 1 || length > MAX_DONATION_NAME || text.trim() === '') {
    throw new Refusal(400, 'a public donation has a name of 1 to 100 characters, not only spaces');
  }
  return text;
}

/**
 * Donations (request 80). A signed-in account gives an amount in cents to OpenStay: the provider is asked for a payment of it, with
 * `donation:<id>` as its reference, and the donor is given the `payUrl` the provider gave. The donation is kept only once the provider
 * has answered, so every donation the donor is given has its address, and the provider is asked once per donation: the donation's id is
 * the `Idempotency-Key`, and nothing asks again. A donation is `pending` until the provider says `payment.succeeded` (then `paid`, with
 * its fee) or `payment.failed` (then `failed`). A donation never changes a booking: it is no booking's payment, is paid to no host, and
 * gets no receipt.
 */
export class Donations {
  constructor(
    private readonly database: Database,
    private readonly bookings: Bookings,
    private readonly provider: PaymentProvider | undefined,
  ) {}

  /**
   * Gives `input` as `accountId`, and answers the donation's id. Refused (409) on a server with no payment provider. A public donation
   * needs a name (400). A `bookingId` must be a booking of the donor's: one they cannot see is a 404, one that is not theirs a 403. A
   * provider that does not answer refuses the donation (424), and nothing is kept.
   */
  async give(accountId: string, input: DonationInput): Promise<string> {
    if (this.provider === undefined) {
      throw new Refusal(409, 'payments are not set up on this server');
    }
    const isPublic = input.public ?? false;
    const name = isPublic ? publicNameOf(input.name) : null;
    const bookingId = input.bookingId ?? null;
    if (bookingId !== null) {
      const booking = await this.bookings.visible(bookingId, accountId);
      if (booking.traveller_id !== accountId) {
        throw new Refusal(403, 'a donation can name only a booking of its donor');
      }
    }
    const id = randomUUID();
    // A donation is in euros (request 87).
    const asked = await this.provider.createPayment(input.amount, 'EUR', `donation:${id}`, id);
    await this.database
      .prepare(
        `INSERT INTO donations (id, account_id, booking_id, amount, is_public, name, status, provider_id, pay_url, fee, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, 0, ?)`,
      )
      .run(id, accountId, bookingId, input.amount, isPublic, name, asked.id, asked.payUrl, clockIso());
    return id;
  }

  /** The donation `id` as its donor reads it. Anyone else, or an unknown id, gets a 404. */
  async get(id: string, accountId: string): Promise<Donation> {
    const row = (await this.database
      .prepare(
        'SELECT id, booking_id, amount, is_public, name, status, pay_url, fee FROM donations WHERE id = ? AND account_id = ?',
      )
      .get(id, accountId)) as unknown as Row | undefined;
    if (row === undefined) {
      throw new Refusal(404, 'there is no such donation');
    }
    return toDonation(row);
  }

  /** The donor's donations, the most recent first. */
  async mine(accountId: string): Promise<Donation[]> {
    const rows = (await this.database
      .prepare(
        'SELECT id, booking_id, amount, is_public, name, status, pay_url, fee FROM donations WHERE account_id = ? ORDER BY seq DESC',
      )
      .all(accountId)) as unknown as Row[];
    return rows.map(toDonation);
  }

  /**
   * Marks the provider's payment paid, with its fee. Only a pending donation becomes paid, so a repeated event changes nothing and a
   * failed one stays failed. A payment OpenStay does not hold as a donation is left alone. Called inside the webhook's transaction.
   * The donation is dated by OpenStay's clock at this moment, not by the webhook's `created`: the month it is listed in (request 81)
   * is the month OpenStay learned it had succeeded.
   */
  async applySucceeded(providerPaymentId: string, fee: number): Promise<void> {
    await this.database
      .prepare(
        "UPDATE donations SET status = 'paid', fee = ?, settled_at = ? WHERE provider_id = ? AND status = 'pending'",
      )
      .run(fee, clockIso(), providerPaymentId);
  }

  /**
   * The public donations of a month (`YYYY-MM`, in UTC, by the month each was paid in): a paid donation that is public, as its
   * name and amount only, the largest first, and of two of the same amount the one paid first. Each donation is listed on its own.
   * Nothing else is read: no donor, no booking, no fee. A month that is not `YYYY-MM` is refused (400).
   */
  async donorsOf(month: string): Promise<Donor[]> {
    if (!MONTH.test(month)) {
      throw new Refusal(400, 'the month is YYYY-MM');
    }
    const rows = (await this.database
      .prepare(
        `SELECT name, amount FROM donations
          WHERE status = 'paid' AND is_public = TRUE AND substr(settled_at, 1, 7) = ?
          ORDER BY amount DESC, settled_at ASC, seq ASC`,
      )
      .all(month)) as unknown as Donor[];
    return rows.map(row => ({ name: row.name, amount: row.amount }));
  }

  /** Marks the provider's payment failed. Only a pending donation fails; a paid one stays paid. */
  async applyFailed(providerPaymentId: string): Promise<void> {
    await this.database
      .prepare("UPDATE donations SET status = 'failed' WHERE provider_id = ? AND status = 'pending'")
      .run(providerPaymentId);
  }
}

function toDonation(row: Row): Donation {
  return {
    id: row.id,
    amount: row.amount,
    bookingId: row.booking_id,
    public: row.is_public,
    name: row.name,
    status: row.status,
    payUrl: row.pay_url,
    fee: row.fee,
  };
}
