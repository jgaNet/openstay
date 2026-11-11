import { randomUUID } from 'node:crypto';
import { recordDecision } from '../audit/audit';
import type { Bookings, Row } from '../bookings/bookings';
import { clockIso, clockNow } from '../clock';
import type { Database } from '../database';
import { dayOf, daysFromToday } from '../dates';
import { Refusal } from '../errors';
import { Currency, currencyOf } from '../listings/currencies';
import { MAX_NOTE } from '../moderation/moderation';
import type { RefundStatus, Refunds } from '../payments/refunds';
import { inTransaction } from '../transactions';

/** A claim is opened from the day after the stay's check-out, up to this many days after it. */
export const CLAIM_WINDOW_DAYS = 14;

/** The longest description or answer of a claim, in characters. */
export const MAX_CLAIM_TEXT = 2000;

/** Who opened a claim: the traveller of the stay, or its host side (the host, or a manager of its organisation). */
export const CLAIM_OPENERS = ['traveller', 'host'] as const;
export type ClaimOpener = (typeof CLAIM_OPENERS)[number];

/** What an administrator decides: the traveller is in the right, the host is, or the claim is rejected. */
export const CLAIM_OUTCOMES = ['traveller', 'host', 'rejected'] as const;
export type ClaimOutcome = (typeof CLAIM_OUTCOMES)[number];

/** Where a claim is: opened and waiting for the other side, answered and waiting for an administrator, or decided. */
export type ClaimStatus = 'open' | 'answered' | 'decided';

/** The answer of the other side: its text, the account that gave it, and when. */
export interface ClaimAnswer {
  text: string;
  by: string;
  at: string;
}

/**
 * The decision of an administrator: the outcome, the note saying why, the amount decided, and when. `amount` is in cents, and is set
 * only for a claim the traveller opened and decided for the traveller (the amount given, or the claim's own); otherwise `null`.
 */
export interface ClaimDecision {
  outcome: ClaimOutcome;
  note: string;
  amount: number | null;
  at: string;
}

/**
 * The refund a decided claim makes, as the claim reads it: what it moves, in cents, and its status: `owed` (opened, not yet taken by
 * the provider), `pending` (asked, not yet said succeeded), or `refunded` (the provider said so).
 */
export interface ClaimRefund {
  amount: number;
  status: 'owed' | 'pending' | 'refunded';
}

/**
 * A claim as the API answers it. `amount` is in cents: what the claim asks for, which no decision moves. `refund` is the refund the
 * decision makes, or `null` when it makes none (request 72).
 */
export interface Claim {
  id: string;
  bookingId: string;
  openedBy: ClaimOpener;
  /** The claim's amount is in this currency, the booking's (request 87). */
  currency: Currency;
  amount: number;
  description: string;
  createdAt: string;
  answer: ClaimAnswer | null;
  status: ClaimStatus;
  decision: ClaimDecision | null;
  refund: ClaimRefund | null;
}

/** A claim row as the database keeps it, with the refund the claim's decision made (its latest one not failed), if any. */
interface ClaimRow {
  id: string;
  booking_id: string;
  opened_by: ClaimOpener;
  opener_id: string;
  currency: string;
  amount: number;
  description: string;
  created_at: string;
  status: ClaimStatus;
  answer_text: string | null;
  answer_by: string | null;
  answer_at: string | null;
  decision_outcome: ClaimOutcome | null;
  decision_note: string | null;
  decision_at: string | null;
  decision_amount: number | null;
  refund_amount: number | null;
  refund_status: RefundStatus | null;
}

/** The columns a claim is read from, with the refund of the claim read from the refunds it is the reason of. */
const CLAIM_COLUMNS = `id, booking_id, opened_by, opener_id, currency, amount, description, created_at, status, answer_text, answer_by, answer_at,
  decision_outcome, decision_note, decision_at, decision_amount,
  (SELECT r.amount FROM refunds r WHERE r.claim_id = booking_claims.id AND r.status <> 'failed' ORDER BY r.seq DESC LIMIT 1) AS refund_amount,
  (SELECT r.status FROM refunds r WHERE r.claim_id = booking_claims.id AND r.status <> 'failed' ORDER BY r.seq DESC LIMIT 1) AS refund_status`;

/** The side of a booking an account is on: its traveller, or its host side. */
type Side = 'traveller' | 'host';

/** Whether a text is 1 to `max` characters (counted as written, by code point) and not only spaces. */
export function isText(text: string, max: number): boolean {
  const length = Array.from(text).length;
  return length >= 1 && length <= max && text.trim() !== '';
}

/**
 * Claims on a stay (request 71). A stay that took place (confirmed, with its check-out before today) can have one claim at a time:
 * opened by its traveller or its host side from the day after check-out up to `CLAIM_WINDOW_DAYS` days after it, answered once by the
 * other side, and decided once by an administrator, who writes the decision and its audit entry in one transaction. A decision for the
 * traveller on the traveller's own claim says what is owed to the traveller (`decision.amount`, request 72), and the refund it opens moves
 * what is left to refund of that, if the booking was paid through the provider: the decision keeps what was owed, the refund what moved.
 *
 * Nothing is stored by a read: whether a stay took place, and whether its window is open, are read from the stay's stored status and
 * dates each time.
 */
export class Claims {
  constructor(
    private readonly database: Database,
    private readonly bookings: Bookings,
    private readonly refunds: Refunds,
  ) {}

  /**
   * Opens a claim on the stay of `bookingId` as `accountId`, and answers its id. The stay must be visible to the account (404), and
   * the account must be its traveller or on its host side (403). The description is checked before the stay's state is: 1 to 2,000
   * characters, not only spaces (400). Only a stay that took place can have a claim (409), and only up to `CLAIM_WINDOW_DAYS` days
   * after its check-out (409). A stay with a claim open or answered takes no second one (409). The check and the insert share one
   * transaction, so of two claims opened at the same moment, one is written and the other is refused.
   */
  async open(bookingId: string, accountId: string, input: { amount: number; description: string }): Promise<string> {
    return inTransaction(this.database, async () => {
      const now = clockNow();
      const row = await this.bookings.visible(bookingId, accountId);
      const side = await this.sideOf(row, accountId);
      if (side === undefined) {
        throw new Refusal(403, 'only the traveller or the host side of a booking opens a claim');
      }
      if (!isText(input.description, MAX_CLAIM_TEXT)) {
        throw new Refusal(400, 'the description is from 1 to 2,000 characters, not only spaces');
      }
      if (!(await this.bookings.tookPlace(row, now))) {
        throw new Refusal(409, 'only a stay that took place can have a claim');
      }
      if (windowClosed(row.check_out, now)) {
        throw new Refusal(409, `a claim is opened up to ${CLAIM_WINDOW_DAYS} days after check-out`);
      }
      const live = await this.database
        .prepare("SELECT 1 AS found FROM booking_claims WHERE booking_id = ? AND status IN ('open', 'answered')")
        .get(bookingId);
      if (live !== undefined) {
        throw new Refusal(409, 'the stay has a claim open or answered already');
      }
      const id = randomUUID();
      await this.database
        .prepare(
          `INSERT INTO booking_claims (id, booking_id, opened_by, opener_id, amount, description, created_at, status, currency)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)`,
        )
        .run(id, bookingId, side, accountId, input.amount, input.description, clockIso(), row.currency);
      return id;
    });
  }

  /**
   * The other side of a claim answers it once, as `accountId`, with `text` (1 to 2,000 characters, not only spaces). Answers the claim
   * as it now reads. The claim must be visible to the account (404); the side that opened it, or anyone not on a side of the stay, is
   * refused (403); a second answer, or an answer to a decided claim, is refused (409).
   */
  async answer(claimId: string, accountId: string, text: string): Promise<Claim> {
    return inTransaction(this.database, async () => {
      const claim = await this.find(claimId);
      const row = await this.bookings.visible(claim.bookingId, accountId);
      const side = await this.sideOf(row, accountId);
      if (side === undefined || side === claim.openedBy) {
        throw new Refusal(403, 'only the other side of a claim answers it');
      }
      if (!isText(text, MAX_CLAIM_TEXT)) {
        throw new Refusal(400, 'the answer is from 1 to 2,000 characters, not only spaces');
      }
      if (claim.status === 'decided') {
        throw new Refusal(409, 'the claim is decided already');
      }
      if (claim.status === 'answered') {
        throw new Refusal(409, 'the claim is answered already');
      }
      const at = clockIso();
      const changed = await this.database
        .prepare(
          "UPDATE booking_claims SET status = 'answered', answer_text = ?, answer_by = ?, answer_at = ? WHERE id = ? AND status = 'open'",
        )
        .run(text, accountId, at, claimId);
      if (changed.changes === 0) {
        throw new Refusal(409, 'the claim is answered already');
      }
      return this.get(claimId, accountId, false);
    });
  }

  /**
   * The claim of the id as `viewerId` reads it. Its booking's readers see it (the traveller, the host side, and the viewers of the
   * organisation), and so do the administrators (`administrator`). Anyone else, or an unknown id, gets a 404.
   */
  async get(claimId: string, viewerId: string, administrator: boolean): Promise<Claim> {
    const row = await this.findRow(claimId);
    if (row === undefined) {
      throw new Refusal(404, 'there is no such claim');
    }
    await this.readable(row.booking_id, viewerId, administrator);
    return toClaim(row);
  }

  /** The claims of a stay, the oldest first, as `viewerId` reads them (see `get`). An unknown stay, or one not visible, gets a 404. */
  async ofBooking(bookingId: string, viewerId: string, administrator: boolean): Promise<Claim[]> {
    await this.readable(bookingId, viewerId, administrator);
    const rows = (await this.database
      .prepare(`SELECT ${CLAIM_COLUMNS} FROM booking_claims WHERE booking_id = ? ORDER BY created_at, seq`)
      .all(bookingId)) as unknown as ClaimRow[];
    return rows.map(toClaim);
  }

  /** The claims waiting for a decision, `open` and `answered`, the oldest first. */
  async waiting(): Promise<Claim[]> {
    const rows = (await this.database
      .prepare(
        `SELECT ${CLAIM_COLUMNS} FROM booking_claims WHERE status IN ('open', 'answered') ORDER BY created_at, seq`,
      )
      .all()) as unknown as ClaimRow[];
    return rows.map(toClaim);
  }

  /**
   * Decides a claim that is open or answered, as `administratorId`: `outcome` for the traveller, for the host, or `rejected`, with
   * `note` saying why (1 to 500 characters, not only spaces; 400 otherwise). The decision and its audit entry are written in one
   * transaction, so the entry is kept with the decision or not at all. A claim that does not exist is a 404; a decided one is refused
   * (409): a claim is decided once. Answers the claim as it now reads.
   *
   * `amount` (request 72) is the amount decided, in cents, from 1 up to the claim's amount, and it may be given only for a claim the
   * traveller opened, decided for the traveller (400 otherwise). Without it, that decision is for the claim's own amount. Every other
   * decision has no amount. The amount decided is stored as decided. When the booking's payment succeeded at the provider, the
   * decision also opens the refund of what is left to refund of it, up to that amount (see `Refunds.claimRefund`), in the same
   * transaction: a server with no provider refuses the decision (409) then, and writes nothing.
   */
  async decide(
    claimId: string,
    administratorId: string,
    outcome: ClaimOutcome,
    note: string,
    amount?: number,
  ): Promise<Claim> {
    return inTransaction(this.database, async () => {
      const claim = await this.find(claimId);
      if (!isText(note, MAX_NOTE)) {
        throw new Refusal(400, 'the note is from 1 to 500 characters, not only spaces');
      }
      if (amount !== undefined && (claim.openedBy !== 'traveller' || outcome !== 'traveller')) {
        throw new Refusal(400, 'an amount is given only for a claim the traveller opened, decided for the traveller');
      }
      if (amount !== undefined && (!Number.isInteger(amount) || amount < 1 || amount > claim.amount)) {
        throw new Refusal(400, "the amount is from 1 cent up to the claim's amount");
      }
      if (claim.status === 'decided') {
        throw new Refusal(409, 'a claim is decided once');
      }
      const owed = claim.openedBy === 'traveller' && outcome === 'traveller' ? (amount ?? claim.amount) : null;
      const at = clockIso();
      const changed = await this.database
        .prepare(
          "UPDATE booking_claims SET status = 'decided', decision_outcome = ?, decision_note = ?, decision_at = ?, decision_amount = ? WHERE id = ? AND status <> 'decided'",
        )
        .run(outcome, note, at, owed, claimId);
      if (changed.changes === 0) {
        throw new Refusal(409, 'a claim is decided once');
      }
      if (owed !== null) {
        await this.refunds.claimRefund(claimId, claim.bookingId, owed, note, administratorId);
      }
      await recordDecision(this.database, {
        at,
        adminId: administratorId,
        action: 'claim-decided',
        subjectId: claimId,
        note,
      });
      return this.get(claimId, administratorId, true);
    });
  }

  /** The side of the stay an account is on: its traveller, its host side, or none (a viewer, or a stranger). */
  private async sideOf(row: Row, accountId: string): Promise<Side | undefined> {
    if (row.traveller_id === accountId) {
      return 'traveller';
    }
    return (await this.bookings.decides(row, accountId)) ? 'host' : undefined;
  }

  /** Refuses (404) a claim's stay that the reader may not see, unless the reader is an administrator. */
  private async readable(bookingId: string, viewerId: string, administrator: boolean): Promise<void> {
    if (administrator) {
      return;
    }
    await this.bookings.visible(bookingId, viewerId);
  }

  private async find(claimId: string): Promise<Claim> {
    const row = await this.findRow(claimId);
    if (row === undefined) {
      throw new Refusal(404, 'there is no such claim');
    }
    return toClaim(row);
  }

  private async findRow(claimId: string): Promise<ClaimRow | undefined> {
    return (await this.database
      .prepare(`SELECT ${CLAIM_COLUMNS} FROM booking_claims WHERE id = ?`)
      .get(claimId)) as unknown as ClaimRow | undefined;
  }
}

/**
 * Whether the window of a stay's claims is closed: its check-out is more than `CLAIM_WINDOW_DAYS` whole days before today. The day
 * after check-out is the first day it is open.
 */
function windowClosed(checkOut: string, now: number): boolean {
  return -daysFromToday(dayOf(checkOut) ?? NaN, now) > CLAIM_WINDOW_DAYS;
}

/**
 * The status of a claim's refund as the claim reads it: an opening refund the provider has not yet taken is `owed`, a pending one is
 * `pending`, and a succeeded one is `refunded`. A failed refund is never the claim's (a failed one is opened again, see `applyReport`).
 */
function claimRefundStatus(status: RefundStatus): ClaimRefund['status'] {
  if (status === 'succeeded') return 'refunded';
  if (status === 'pending') return 'pending';
  return 'owed';
}

/** A claim row as the API answers it. */
function toClaim(row: ClaimRow): Claim {
  return {
    id: row.id,
    bookingId: row.booking_id,
    openedBy: row.opened_by,
    currency: currencyOf(row.currency),
    amount: row.amount,
    description: row.description,
    createdAt: row.created_at,
    answer:
      row.answer_at === null
        ? null
        : { text: row.answer_text as string, by: row.answer_by as string, at: row.answer_at },
    status: row.status,
    decision:
      row.decision_at === null
        ? null
        : {
            outcome: row.decision_outcome as ClaimOutcome,
            note: row.decision_note as string,
            amount: row.decision_amount,
            at: row.decision_at,
          },
    refund:
      row.refund_status === null
        ? null
        : { amount: row.refund_amount as number, status: claimRefundStatus(row.refund_status) },
  };
}
