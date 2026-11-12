import { clockIso } from '../clock';
import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import { NoticePreferenceStore } from './preferences';
import { DEFAULT_ACCOUNT_LANGUAGE } from '../accounts/accounts';

/** What a notice tells the host: a booking confirmed at once, or a request waiting for the host's decision. */
export type BookingNoticeKind = 'booking-confirmed' | 'booking-requested';

/** The table that keeps a notice until it is accepted: a booking's notices, a message's, or an email verification code's. */
type NoticeTable =
  'notices' | 'message_notices' | 'cancellation_notices' | 'email_verification_notices' | 'calendar_conflicts';

/** A notice the notification service has not accepted yet: its own id, the table that keeps it, and the JSON body it is sent with. */
export interface Notice {
  id: string;
  table: NoticeTable;
  body: Record<string, string>;
}

/** The longest the notification service may take to answer one notice, in milliseconds. */
export const NOTICE_TIMEOUT_MS = 2_000;
/** The wait before the first resend of a notice the service refused, in milliseconds. */
export const FIRST_RESEND_MS = 1_000;
/** The longest wait between two attempts at one notice, in milliseconds. */
export const MAX_RESEND_MS = 5_000;
/** How long after a message notice an account is not told of the conversation's new messages, in seconds, when not set. */
export const DEFAULT_MESSAGE_NOTICE_WINDOW_SECONDS = 900;

/** Checks the notification service's address (`NOTIFY_URL`): an http or https address. Returns it. */
export function checkNotifyUrl(url: string): string {
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    throw new Error('NOTIFY_URL is an http or https address');
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('NOTIFY_URL is an http or https address');
  }
  return url;
}

/** Checks the window of message notices (`MESSAGE_NOTICE_WINDOW_SECONDS`): a whole number of seconds, 0 or more. Returns it. */
export function checkMessageNoticeWindow(seconds: number): number {
  if (!Number.isSafeInteger(seconds) || seconds < 0) {
    throw new Error('MESSAGE_NOTICE_WINDOW_SECONDS is a whole number of seconds, at least 0');
  }
  return seconds;
}

/** The language an account reads its notices in (request 86), as it is now. */
export async function languageOf(database: Database, accountId: string): Promise<string> {
  const row = (await database.prepare('SELECT language FROM accounts WHERE id = ?').get(accountId)) as
    { language: string } | undefined;
  return row === undefined ? DEFAULT_ACCOUNT_LANGUAGE : row.language;
}

/*
 * Each notice body carries `lang`, the language of the account it is for, as that account's language was when the notice arose
 * (request 86): a resend sends the same body, and the stored `lang` is what the notice is sent with.
 */

/** The notice of a new booking: the host is told it is confirmed, or that it awaits the host's decision. */
function bookingNotice(id: string, kind: BookingNoticeKind, hostId: string, bookingId: string, lang: string): Notice {
  return { id, table: 'notices', body: { id, kind, hostId, bookingId, lang } };
}

/** The notice of a new message: the account it is for is told the conversation has a message waiting. */
function messageNotice(id: string, accountId: string, conversationId: string, lang: string): Notice {
  return { id, table: 'message_notices', body: { id, kind: 'message', accountId, conversationId, lang } };
}

/** The notice of a booking the platform cancelled: its traveller is told. */
function cancellationNotice(id: string, accountId: string, bookingId: string, lang: string): Notice {
  return { id, table: 'cancellation_notices', body: { id, kind: 'booking-cancelled', accountId, bookingId, lang } };
}

/** The notice of an email verification code: the account is sent its email and the code to give back (request 76). */
function emailVerificationNotice(id: string, accountId: string, email: string, code: string, lang: string): Notice {
  return {
    id,
    table: 'email_verification_notices',
    body: { id, kind: 'email-verification', accountId, email, code, lang },
  };
}

/**
 * The notice of a calendar conflict (request 97): the host of the listing is told that an outside calendar's event shares nights
 * with a confirmed booking. Its body names the calendar's address, the event's UID, and its nights as `from` (the first) and `to`
 * (the day after the last).
 */
export function calendarConflictNotice(
  id: string,
  event: { hostId: string; listingId: string; bookingId: string; url: string; uid: string; from: string; to: string },
  lang: string,
): Notice {
  return {
    id,
    table: 'calendar_conflicts',
    body: {
      id,
      kind: 'calendar-conflict',
      hostId: event.hostId,
      bookingId: event.bookingId,
      listingId: event.listingId,
      url: event.url,
      uid: event.uid,
      from: event.from,
      to: event.to,
      lang,
    },
  };
}

/**
 * Sends the notices of the application to the notification service at `url`: a host's notice of a booking, an account's
 * notice of a message, and a host's notice of a calendar conflict. Without a `url` nothing is recorded and nothing is sent.
 *
 * A notice is written in the same transaction as the booking or the message it is about, so one recorded has its notice and
 * one not recorded has none. It is sent once the transaction has committed, and sent again, with the same id and body, until
 * the service answers with a 2xx: a notice the service accepted is marked in the database and never sent again. The same id
 * lets the service recognise a notice sent twice, after a crash between its acceptance and the mark. Starting the application
 * sends every notice not yet accepted, so a server killed mid-way resumes where it stopped.
 *
 * An account is sent a message notice for a conversation at most once per `messageWindowSeconds`, counted from the last one sent;
 * the messages in between are not told later either.
 */
export class Notices {
  private readonly deliveries = new Map<string, Promise<void>>();
  private readonly aborts = new AbortController();
  private stopped = false;
  private readonly preferences: NoticePreferenceStore;

  constructor(
    private readonly database: Database,
    private readonly url?: string,
    private readonly messageWindowSeconds = DEFAULT_MESSAGE_NOTICE_WINDOW_SECONDS,
  ) {
    this.preferences = new NoticePreferenceStore(database);
  }

  /** Whether a notification service is configured: without one, no notice is kept or sent. */
  get configured(): boolean {
    return this.url !== undefined;
  }

  /**
   * Records the notice of a new booking. Call it inside the transaction that makes the booking. Returns the notice to
   * `deliver` once that transaction has committed, or `undefined` when no service is configured, or when the host has turned
   * this kind of notice off: a notice not sent is not recorded.
   */
  async record(bookingId: string, hostId: string, kind: BookingNoticeKind, at: string): Promise<Notice | undefined> {
    if (this.url === undefined || !(await this.preferences.isOn(hostId, kind))) {
      return undefined;
    }
    const lang = await languageOf(this.database, hostId);
    const notice = bookingNotice(randomUUID(), kind, hostId, bookingId, lang);
    await this.database
      .prepare('INSERT INTO notices (id, booking_id, host_id, kind, created_at, lang) VALUES (?, ?, ?, ?, ?, ?)')
      .run(notice.id, bookingId, hostId, kind, at, lang);
    return notice;
  }

  /**
   * Records the notice to a booking's traveller that the platform cancelled it. Call it inside the transaction that cancels the
   * booking. Returns the notice to `deliver` once that transaction has committed, or `undefined` when no service is configured.
   */
  async recordCancellation(bookingId: string, travellerId: string, at: string): Promise<Notice | undefined> {
    if (this.url === undefined) {
      return undefined;
    }
    const lang = await languageOf(this.database, travellerId);
    const notice = cancellationNotice(randomUUID(), travellerId, bookingId, lang);
    await this.database
      .prepare('INSERT INTO cancellation_notices (id, booking_id, account_id, created_at, lang) VALUES (?, ?, ?, ?, ?)')
      .run(notice.id, bookingId, travellerId, at, lang);
    return notice;
  }

  /**
   * Records the notice carrying an email verification code (request 76), to `email` of `accountId`. Call it inside the transaction
   * that stores the code. Returns the notice to `deliver` once that transaction has committed, or `undefined` when no service is
   * configured: nothing is sent then, and nothing is kept. It is not turned off by any preference: a security notice is always sent.
   */
  async recordEmailVerification(
    accountId: string,
    email: string,
    code: string,
    at: string,
  ): Promise<Notice | undefined> {
    if (this.url === undefined) {
      return undefined;
    }
    const lang = await languageOf(this.database, accountId);
    const notice = emailVerificationNotice(randomUUID(), accountId, email, code, lang);
    await this.database
      .prepare(
        'INSERT INTO email_verification_notices (id, account_id, email, code, created_at, lang) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(notice.id, accountId, email, code, at, lang);
    return notice;
  }

  /**
   * Records the notice of a new message sent at `at` in `conversationId`, to `accountId`. Call it inside the transaction that
   * writes the message, after the message's lock is taken, so the window is read as it stands. Returns the notice to `deliver`
   * once that transaction has committed; `undefined` when no service is configured, when the account has turned message notices off,
   * or when the account was sent a notice for the conversation within the window before `at`. A notice not sent is not recorded, so
   * it does not open the window.
   */
  async recordMessage(conversationId: string, accountId: string, at: string): Promise<Notice | undefined> {
    if (this.url === undefined || !(await this.preferences.isOn(accountId, 'message'))) {
      return undefined;
    }
    const last = (await this.database
      .prepare(
        'SELECT created_at FROM message_notices WHERE conversation_id = ? AND account_id = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(conversationId, accountId)) as { created_at: string } | undefined;
    if (last !== undefined && Date.parse(at) - Date.parse(last.created_at) < this.messageWindowSeconds * 1000) {
      return undefined;
    }
    const lang = await languageOf(this.database, accountId);
    const notice = messageNotice(randomUUID(), accountId, conversationId, lang);
    await this.database
      .prepare('INSERT INTO message_notices (id, conversation_id, account_id, created_at, lang) VALUES (?, ?, ?, ?, ?)')
      .run(notice.id, conversationId, accountId, at, lang);
    return notice;
  }

  /** Sends a notice in the background, until the service accepts it. Call it once the notice's transaction has committed. */
  async deliver(notice: Notice): Promise<void> {
    await this.start(notice);
  }

  /** Sends, in the background, every notice the database holds that the service has not accepted yet. */
  async resume(): Promise<void> {
    if (this.url === undefined) {
      return;
    }
    const bookings = (await this.database
      .prepare(
        'SELECT id, kind, host_id, booking_id, lang FROM notices WHERE accepted_at IS NULL ORDER BY created_at, id',
      )
      .all()) as unknown as {
      id: string;
      kind: BookingNoticeKind;
      host_id: string;
      booking_id: string;
      lang: string;
    }[];
    for (const row of bookings) {
      await this.start(bookingNotice(row.id, row.kind, row.host_id, row.booking_id, row.lang));
    }
    const cancellations = (await this.database
      .prepare(
        'SELECT id, account_id, booking_id, lang FROM cancellation_notices WHERE accepted_at IS NULL ORDER BY created_at, id',
      )
      .all()) as unknown as { id: string; account_id: string; booking_id: string; lang: string }[];
    for (const row of cancellations) {
      await this.start(cancellationNotice(row.id, row.account_id, row.booking_id, row.lang));
    }
    const messages = (await this.database
      .prepare(
        'SELECT id, account_id, conversation_id, lang FROM message_notices WHERE accepted_at IS NULL ORDER BY created_at, id',
      )
      .all()) as unknown as { id: string; account_id: string; conversation_id: string; lang: string }[];
    for (const row of messages) {
      await this.start(messageNotice(row.id, row.account_id, row.conversation_id, row.lang));
    }
    const verifications = (await this.database
      .prepare(
        'SELECT id, account_id, email, code, lang FROM email_verification_notices WHERE accepted_at IS NULL ORDER BY created_at, id',
      )
      .all()) as unknown as { id: string; account_id: string; email: string; code: string; lang: string }[];
    for (const row of verifications) {
      await this.start(emailVerificationNotice(row.id, row.account_id, row.email, row.code, row.lang));
    }
    const conflicts = (await this.database
      .prepare(
        `SELECT id, listing_id, url, uid, booking_id, host_id, first_night, end_night, lang FROM calendar_conflicts
          WHERE noticed AND accepted_at IS NULL ORDER BY created_at, id`,
      )
      .all()) as unknown as {
      id: string;
      listing_id: string;
      url: string;
      uid: string;
      booking_id: string;
      host_id: string;
      first_night: string;
      end_night: string;
      lang: string;
    }[];
    for (const row of conflicts) {
      await this.start(
        calendarConflictNotice(
          row.id,
          {
            hostId: row.host_id,
            listingId: row.listing_id,
            bookingId: row.booking_id,
            url: row.url,
            uid: row.uid,
            from: row.first_night,
            to: row.end_night,
          },
          row.lang,
        ),
      );
    }
  }

  /**
   * Stops sending: the attempt in flight is abandoned and the wait before a resend ends. A notice not yet accepted stays in
   * the database, to be sent when the application starts again. Waits until every sender has finished, so the database
   * can be closed after it returns.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    this.aborts.abort();
    await Promise.allSettled([...this.deliveries.values()]);
  }

  private async start(notice: Notice): Promise<void> {
    const url = this.url;
    if (url === undefined || this.stopped || this.deliveries.has(notice.id)) {
      return;
    }
    const delivery = this.sendUntilAccepted(notice, url).finally(() => this.deliveries.delete(notice.id));
    this.deliveries.set(notice.id, delivery);
  }

  /** Sends the notice, and resends it after each refusal, until it is accepted or the application stops. Never rejects. */
  private async sendUntilAccepted(notice: Notice, url: string): Promise<void> {
    let refusals = 0;
    while (!this.stopped) {
      if ((await this.attempt(notice, url)) && (await this.markAccepted(notice))) {
        return;
      }
      refusals += 1;
      await sleep(Math.min(FIRST_RESEND_MS * 2 ** (refusals - 1), MAX_RESEND_MS), this.aborts.signal);
    }
  }

  /** One attempt: true when the service answers with a 2xx within `NOTICE_TIMEOUT_MS`. Never rejects. */
  private async attempt(notice: Notice, url: string): Promise<boolean> {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(notice.body),
        signal: AbortSignal.any([this.aborts.signal, AbortSignal.timeout(NOTICE_TIMEOUT_MS)]),
      });
      const accepted = response.ok;
      await response.text();
      return accepted;
    } catch {
      return false;
    }
  }

  /** Marks a notice the service accepted. False when the database could not be written: the notice is then sent again. */
  private async markAccepted(notice: Notice): Promise<boolean> {
    try {
      await this.database.prepare(`UPDATE ${notice.table} SET accepted_at = ? WHERE id = ?`).run(clockIso(), notice.id);
      return true;
    } catch {
      return false;
    }
  }
}

/** Waits `ms` milliseconds, or until `signal` aborts, whichever comes first. Never rejects. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}
