import { randomUUID } from 'node:crypto';
import { clockIso, clockNow } from '../clock';
import type { Database } from '../database';
import type { Bookings } from '../bookings/bookings';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { AttachmentType, MAX_ATTACHMENT_BYTES, typeOf } from '../conversations/attachment-types';
import type { BookingPayments } from './booking-payments';

/** The days a host has to confirm or contest a proof of transfer before it reads `unconfirmed`, until the application says otherwise. */
export const DEFAULT_TRANSFER_CONFIRM_DAYS = 7;

/** The largest proof of transfer, in bytes: 5 MB. */
export const MAX_PROOF_BYTES = MAX_ATTACHMENT_BYTES;

/** A proof's file name is 1 to this many characters. */
export const MAX_PROOF_NAME_CHARACTERS = 255;

const DAY_MS = 86_400_000;

/** Checks how many days a proof waits for its host: a whole number of days, at least 1. Returns it. */
export function checkTransferConfirmDays(days: number): number {
  if (!Number.isSafeInteger(days) || days < 1) {
    throw new Error('TRANSFER_CONFIRM_DAYS is a whole number of days, at least 1');
  }
  return days;
}

/**
 * Where a traveller's transfer stands: `proof-sent` once its proof is sent, `confirmed-by-host` or `contested` once the host side
 * decides, and `unconfirmed` once `TRANSFER_CONFIRM_DAYS` have passed since the proof with no decision.
 */
export type TransferStatus = 'proof-sent' | 'confirmed-by-host' | 'contested' | 'unconfirmed';

/** A booking's transfer as its payment shows it: its status, the proof sent, and when the proof was sent. */
export interface Transfer {
  status: TransferStatus;
  proof: { id: string; name: string; type: AttachmentType; size: number };
  at: string;
}

interface ProofRow {
  id: string;
  booking_id: string;
  traveller_id: string;
  name: string;
  type: AttachmentType;
  size: number;
  sent_at: string;
  decision: 'confirmed' | 'contested' | null;
}

const NO_PROOF = 'there is no proof of transfer for this booking';

/** The booking's proof row, without its content, or `undefined` when none was sent. */
async function proofRow(database: Database, bookingId: string): Promise<ProofRow | undefined> {
  return (await database
    .prepare(
      'SELECT id, booking_id, traveller_id, name, type, size, sent_at, decision FROM transfer_proofs WHERE booking_id = ?',
    )
    .get(bookingId)) as unknown as ProofRow | undefined;
}

/** The status of a proof at `now`: `unconfirmed` is read from when it was sent, never stored. */
function statusOf(row: ProofRow, confirmDays: number, now: number): TransferStatus {
  if (row.decision === 'confirmed') {
    return 'confirmed-by-host';
  }
  if (row.decision === 'contested') {
    return 'contested';
  }
  return now >= Date.parse(row.sent_at) + confirmDays * DAY_MS ? 'unconfirmed' : 'proof-sent';
}

/** The booking's transfer as its payment shows it at `now`, or `null` when its traveller sent no proof. */
export async function transferOf(
  database: Database,
  bookingId: string,
  confirmDays: number,
  now: number,
): Promise<Transfer | null> {
  const row = await proofRow(database, bookingId);
  if (row === undefined) {
    return null;
  }
  return {
    status: statusOf(row, confirmDays, now),
    proof: { id: row.id, name: row.name, type: row.type, size: row.size },
    at: row.sent_at,
  };
}

/**
 * Whether the booking's transfer waits for its host (`proof-sent` or `unconfirmed`): while it does, the booking does not lapse
 * and is not paid through the provider.
 */
export async function transferAwaited(database: Database, bookingId: string): Promise<boolean> {
  return (
    (await database
      .prepare('SELECT 1 FROM transfer_proofs WHERE booking_id = ? AND decision IS NULL')
      .get(bookingId)) !== undefined
  );
}

/** Whether a proof's file name is 1 to 255 characters (code points, so an emoji counts once). */
export function isValidProofName(name: string): boolean {
  const characters = [...name].length;
  return characters >= 1 && characters <= MAX_PROOF_NAME_CHARACTERS;
}

/**
 * The proofs of direct transfers. A booking's traveller sends one file as proof of a bank transfer while its payment is `due`;
 * the host side then confirms it, which declares the payment paid exactly as `BookingPayments.declare` does (never verified), or
 * contests it, which leaves the payment due under its original deadline. OpenStay never claims to know whether the money came.
 */
export class Transfers {
  constructor(
    private readonly database: Database,
    private readonly bookings: Bookings,
    private readonly payments: BookingPayments,
  ) {}

  /**
   * The traveller sends the proof of a transfer for their booking: a PDF, a JPEG or a PNG by its first bytes, of 1 byte to 5 MB,
   * named in 1 to 255 characters (422 otherwise). Only the booking's traveller sends it (403 for anyone else who may see the
   * booking, 404 for anyone else), only while its payment is `due`, and only once per booking (409).
   */
  async send(
    bookingId: string,
    travellerId: string,
    name: string,
    content: Buffer,
  ): Promise<{ id: string; type: AttachmentType; size: number }> {
    return inTransaction(this.database, async () => {
      const booking = await this.bookings.get(bookingId, travellerId);
      if (booking.travellerId !== travellerId) {
        throw new Refusal(403, 'only the traveller of a booking sends a proof of its transfer');
      }
      if (!isValidProofName(name)) {
        throw new Refusal(422, 'a file name is 1 to 255 characters');
      }
      if (content.length === 0 || content.length > MAX_PROOF_BYTES) {
        throw new Refusal(422, 'a file is 1 byte to 5 MB');
      }
      const type = typeOf(content);
      if (type === undefined) {
        throw new Refusal(422, 'a file is a PDF, a JPEG or a PNG');
      }
      if ((await proofRow(this.database, bookingId)) !== undefined) {
        throw new Refusal(409, 'a proof of transfer was already sent for this booking');
      }
      if ((await this.payments.of(booking))?.status !== 'due') {
        throw new Refusal(409, 'a proof of transfer is sent only while the payment is due');
      }
      const id = randomUUID();
      await this.database
        .prepare(
          `INSERT INTO transfer_proofs (id, booking_id, traveller_id, name, type, size, content, sent_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, bookingId, travellerId, name, type, content.length, content, clockIso());
      return { id, type, size: content.length };
    });
  }

  /**
   * The host side confirms the transfer: the payment is declared paid (see `BookingPayments.declare`), unless it already is, and
   * the transfer reads `confirmed-by-host`. Refused (409) unless the transfer is `proof-sent` or `unconfirmed` and the booking is
   * still confirmed.
   */
  async confirm(bookingId: string, hostId: string): Promise<void> {
    await inTransaction(this.database, async () => {
      const proof = await this.decidable(bookingId, hostId);
      const booking = await this.bookings.get(bookingId, hostId);
      const status = (await this.payments.of(booking))?.status;
      if (status === 'due') {
        await this.payments.recordDeclared(bookingId, booking.total, booking.currency);
      } else if (status !== 'declared') {
        throw new Refusal(409, 'only a due payment is confirmed paid by a transfer');
      }
      await this.decide(proof.id, 'confirmed', hostId, null);
    });
  }

  /**
   * The host side contests the transfer, with its reason: the transfer reads `contested`, and the payment is due again under its
   * original deadline. Refused (409) unless the transfer is `proof-sent` or `unconfirmed` and the booking is still confirmed.
   */
  async contest(bookingId: string, hostId: string, reason: string): Promise<void> {
    await inTransaction(this.database, async () => {
      const proof = await this.decidable(bookingId, hostId);
      await this.decide(proof.id, 'contested', hostId, reason);
    });
  }

  /**
   * The proof's file, as `{ type, content }`, for the booking's traveller and whoever reads the booking as its host side. To
   * anyone else, and while there is none, a 404.
   */
  async file(bookingId: string, viewerId: string): Promise<{ type: AttachmentType; content: Buffer }> {
    try {
      await this.bookings.visible(bookingId, viewerId);
    } catch (error) {
      if (error instanceof Refusal && error.statusCode === 404) {
        throw new Refusal(404, NO_PROOF);
      }
      throw error;
    }
    const found = (await this.database
      .prepare('SELECT type, content FROM transfer_proofs WHERE booking_id = ?')
      .get(bookingId)) as unknown as { type: AttachmentType; content: Buffer } | undefined;
    if (found === undefined) {
      throw new Refusal(404, NO_PROOF);
    }
    return found;
  }

  /** The booking's undecided proof, when `hostId` decides for the booking's listing and the booking is still confirmed. */
  private async decidable(bookingId: string, hostId: string): Promise<ProofRow> {
    const row = await this.bookings.visible(bookingId, hostId);
    if (!(await this.bookings.decides(row, hostId))) {
      throw new Refusal(403, 'only the host of a listing confirms or contests a transfer');
    }
    const proof = await proofRow(this.database, bookingId);
    if (proof === undefined || proof.decision !== null) {
      throw new Refusal(409, 'only a transfer that is proof-sent or unconfirmed is confirmed or contested');
    }
    const booking = await this.bookings.get(bookingId, hostId);
    if (booking.status !== 'confirmed') {
      throw new Refusal(409, 'only the transfer of a confirmed booking is confirmed or contested');
    }
    return proof;
  }

  private async decide(
    proofId: string,
    decision: 'confirmed' | 'contested',
    by: string,
    reason: string | null,
  ): Promise<void> {
    await this.database
      .prepare(
        'UPDATE transfer_proofs SET decision = ?, decided_by = ?, decided_at = ?, reason = ? WHERE id = ? AND decision IS NULL',
      )
      .run(decision, by, new Date(clockNow()).toISOString(), reason, proofId);
  }
}
