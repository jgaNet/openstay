import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { DAY_MS } from '../dates';

/** The warning signs an account is flagged for (request 68). Administrators read the flags and decide for themselves. */
export const FLAG_KINDS = ['many-cancellations', 'same-message'] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

/** A traveller is flagged when it cancels more than this many bookings in 24 hours: at the cancellation that makes one more. */
export const CANCELLATIONS_LIMIT = 3;
/** The window the cancellations of a traveller are counted in, in milliseconds. */
const CANCELLATION_WINDOW_MS = DAY_MS;

/** An account is flagged when its first messages with the same text reach more than this many hosts in an hour. */
export const HOSTS_LIMIT = 5;
/** The window the hosts of the same first message are counted in, in milliseconds. */
const MESSAGE_WINDOW_MS = DAY_MS / 24;

/** A flag as an administrator reads it: its id, the account it is for, its kind, and the time of the cancellation or message that raised it. */
export interface Flag {
  id: string;
  accountId: string;
  kind: FlagKind;
  at: string;
}

/**
 * Writes the flag of one kind for an account at `at`, unless the account already has one of that kind on the same UTC day. The unique
 * key of the table keeps it to one, so two servers, or two cancellations at the same moment, give one flag between them.
 */
async function raise(database: Database, accountId: string, kind: FlagKind, at: string): Promise<void> {
  await database
    .prepare(
      'INSERT INTO account_flags (id, account_id, kind, at, day) VALUES (?, ?, ?, ?, ?) ON CONFLICT (account_id, kind, day) DO NOTHING',
    )
    .run(randomUUID(), accountId, kind, at, at.slice(0, 10));
}

/**
 * Checks a cancellation a traveller made at `at`, after it is written, inside its transaction: the bookings the traveller cancelled in
 * the 24 hours up to `at`, this one included, are counted, and the traveller is flagged `many-cancellations` when they are more than
 * `CANCELLATIONS_LIMIT`.
 */
export async function checkCancellations(database: Database, travellerId: string, at: string): Promise<void> {
  const from = new Date(Date.parse(at) - CANCELLATION_WINDOW_MS).toISOString();
  const counted = (await database
    .prepare(
      `SELECT COUNT(*) AS n FROM bookings
        WHERE traveller_id = ? AND cancelled_by = 'traveller' AND cancelled_at > ? AND cancelled_at <= ?`,
    )
    .get(travellerId, from, at)) as { n: number };
  if (counted.n > CANCELLATIONS_LIMIT) {
    await raise(database, travellerId, 'many-cancellations', at);
  }
}

/**
 * Checks the first message of a new conversation a traveller started at `at`, inside its transaction: the conversations it started in
 * the hour up to `at`, this one included, whose first message is exactly `text`, are counted by the hosts of their listings (two
 * listings of one host are one host), and the traveller is flagged `same-message` when they are more than `HOSTS_LIMIT`.
 */
export async function checkSameMessage(
  database: Database,
  travellerId: string,
  text: string,
  at: string,
): Promise<void> {
  const from = new Date(Date.parse(at) - MESSAGE_WINDOW_MS).toISOString();
  const counted = (await database
    .prepare(
      `SELECT COUNT(DISTINCT l.host_id) AS n
         FROM conversations c
         JOIN listings l ON l.id = c.listing_id
         JOIN conversation_messages m ON m.conversation_id = c.id
        WHERE c.traveller_id = ? AND m.text = ? AND m.sent_at > ? AND m.sent_at <= ?
          AND m.seq = (SELECT MIN(f.seq) FROM conversation_messages f WHERE f.conversation_id = c.id)`,
    )
    .get(travellerId, text, from, at)) as { n: number };
  if (counted.n > HOSTS_LIMIT) {
    await raise(database, travellerId, 'same-message', at);
  }
}

/** The flags as an administrator reads them. Reading stores nothing. */
export class AccountFlags {
  constructor(private readonly database: Database) {}

  /** Every flag, the newest first (ties broken by the order they were written, so the order is the same on every read). */
  async list(): Promise<Flag[]> {
    const rows = await this.database
      .prepare('SELECT id, account_id, kind, at FROM account_flags ORDER BY at DESC, seq DESC')
      .all();
    return rows.map(row => ({
      id: row.id as string,
      accountId: row.account_id as string,
      kind: row.kind as FlagKind,
      at: row.at as string,
    }));
  }
}
