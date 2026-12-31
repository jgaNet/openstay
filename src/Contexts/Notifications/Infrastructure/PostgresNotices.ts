import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  AccountSuspensionNoticeBody,
  awaitsPayment,
  NoticeBody,
  NoticeKind,
  NoticeSnapshot,
  OutsideCalendarNoticeBody,
  SettingProposalNoticeBody,
} from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';
import { INoticeRepository } from '@Contexts/Notifications/Domain/Notice/Ports/INoticeRepository';

/**
 * One row a notice. A booking notice has `host_id` and `booking_id`; a cancellation notice has `account_id` (the traveller)
 * and `booking_id`, or `host_id` and `booking_id` when it is told to the host, with who cancelled and the stay's days as JSON; a message notice has `account_id` and `conversation_id`; an email verification has `account_id`, `email`
 * and `code`. The columns a kind does not have are null.
 *
 * A booking owes one notice per kind (a confirmed stay's host notice and its cancellation's traveller notice are two notices
 * about one booking), so `(kind, booking_id)` is unique and storage refuses a second of the same kind. A message notice has
 * no booking, so it is not constrained here: an account is told of a conversation once per window, not once ever.
 *
 * A paid stay's notice has its host, its booking and its days (`starts_on`, `ends_on`); an arrival's instructions have the traveller
 * (`account_id`), the booking, when they arrive (`starts_on`, an instant), the listing's `time_zone` and the `instructions` (ADR 118).
 * A paid stay's notice also has when its payout is released at the latest (`released_by`, told in `time_zone`); a payment's
 * confirmation has the traveller, the booking, its days, the `amount`, the `currency` and `paid_at` (ADR 121).
 *
 * An administrator acting on an account has the account (`account_id`), when the session starts and ends (`starts_on`, `ends_on`, two
 * instants) and the `reason` (ADR 125): once per session, under its id.
 *
 * A calendar conflict has a host, a booking and a listing, and its calendar, event and nights; it is owed once per conflict, and two
 * events on one booking are two conflicts, so its booking is not unique (feature 97).
 *
 * The ALTERs widen a table an earlier run made with the booking columns required, and made `booking_id` unique on its own,
 * so that it takes the other kinds too: a table is not recreated, so its rows are kept.
 */
export const NOTICES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS notices (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    host_id TEXT,
    booking_id TEXT,
    account_id TEXT,
    conversation_id TEXT,
    accepted_at TEXT,
    version INTEGER NOT NULL
  );
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS account_id TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS conversation_id TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS email TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS code TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'en';
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS listing_id TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS calendar_url TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS event_uid TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS starts_on TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS ends_on TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS time_zone TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS instructions TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS amount INTEGER;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS currency TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS paid_at TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS released_by TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS reason TEXT;
  ALTER TABLE notices ADD COLUMN IF NOT EXISTS body_json TEXT;
  CREATE UNIQUE INDEX IF NOT EXISTS notices_once_per_booking ON notices (kind, booking_id) WHERE kind <> 'calendar-conflict';
`;

/** What changed the notices table once (ADR 209): it takes the notices of every kind, not only the booking ones. */
export const NOTICES_MIGRATIONS: [id: string, sql: string][] = [
  [
    '2026-12-07-notices-of-every-kind',
    `
  ALTER TABLE notices ALTER COLUMN host_id DROP NOT NULL;
  ALTER TABLE notices ALTER COLUMN booking_id DROP NOT NULL;
  ALTER TABLE notices DROP CONSTRAINT IF EXISTS notices_booking_id_key;
  DROP INDEX IF EXISTS notices_kind_booking_id;
`,
  ],
];

export type NoticeRow = {
  id: string;
  kind: NoticeKind;
  host_id: string | null;
  booking_id: string | null;
  account_id: string | null;
  conversation_id: string | null;
  email: string | null;
  code: string | null;
  listing_id: string | null;
  calendar_url: string | null;
  event_uid: string | null;
  starts_on: string | null;
  ends_on: string | null;
  time_zone: string | null;
  instructions: string | null;
  amount: number | null;
  currency: string | null;
  paid_at: string | null;
  released_by: string | null;
  reason: string | null;
  body_json: string | null;
  lang: string;
  accepted_at: string | null;
  version: number;
};

/**
 * The notices in the database. A notice is written when it is owed, at version 0 and stored at 1; its acceptance is stored
 * at the version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class PostgresNotices implements INoticeRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('notifications', NOTICES_SCHEMA);
    for (const [id, sql] of NOTICES_MIGRATIONS) database.migration(id, 'notifications', sql);
  }

  async findById(id: string): Promise<Notice | null> {
    const row = await this.database.get<NoticeRow>('SELECT * FROM notices WHERE id = ?', id);
    return row ? Notice.fromSnapshot(toSnapshot(row)) : null;
  }

  async findOwed(): Promise<Notice[]> {
    const rows = await this.database.all<NoticeRow>('SELECT * FROM notices WHERE accepted_at IS NULL ORDER BY seq');
    return rows.map(row => Notice.fromSnapshot(toSnapshot(row)));
  }

  async existsForBooking(bookingId: string, kind: NoticeKind): Promise<boolean> {
    return (
      (await this.database.get('SELECT 1 FROM notices WHERE booking_id = ? AND kind = ?', bookingId, kind)) !==
      undefined
    );
  }

  async save(notice: Notice): Promise<IResult<undefined>> {
    const s: NoticeSnapshot = notice.toSnapshot();
    try {
      if (notice.version === 0) {
        const {
          hostId,
          bookingId,
          accountId,
          conversationId,
          email,
          code,
          listingId,
          calendarUrl,
          eventUid,
          startsOn,
          endsOn,
          timeZone,
          instructions,
          amount,
          currency,
          paidAt,
          releasedBy,
          reason,
          bodyJson,
        } = columnsOf(notice.body);
        await this.database.run(
          'INSERT INTO notices (id, kind, host_id, booking_id, account_id, conversation_id, email, code, listing_id, calendar_url, event_uid, starts_on, ends_on, time_zone, instructions, amount, currency, paid_at, released_by, reason, body_json, lang, accepted_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
          s.id,
          s.kind,
          hostId,
          bookingId,
          accountId,
          conversationId,
          email,
          code,
          listingId,
          calendarUrl,
          eventUid,
          startsOn,
          endsOn,
          timeZone,
          instructions,
          amount,
          currency,
          paidAt,
          releasedBy,
          reason,
          bodyJson,
          notice.body.lang,
          s.acceptedAt,
        );
        return Result.ok();
      }

      const changes = await this.database.run(
        'UPDATE notices SET accepted_at = ?, version = ? WHERE id = ? AND version = ?',
        s.acceptedAt,
        notice.version + 1,
        s.id,
        notice.version,
      );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Notifications', 'A notice changed under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

/**
 * The columns a body is kept in: the host and booking of a stay, the account and booking of a cancellation, the account and
 * conversation of a message, the account, email and code of an email verification, the host, booking, listing and calendar event
 * of a calendar conflict, the account, the session's start and end and the reason of an administrator acting on an account.
 */
function columnsOf(body: NoticeBody) {
  const none = {
    hostId: null,
    bookingId: null,
    accountId: null,
    conversationId: null,
    email: null,
    code: null,
    listingId: null,
    calendarUrl: null,
    eventUid: null,
    startsOn: null,
    endsOn: null,
    timeZone: null as string | null,
    instructions: null as string | null,
    amount: null as number | null,
    currency: null as string | null,
    paidAt: null as string | null,
    releasedBy: null as string | null,
    reason: null as string | null,
    bodyJson: null as string | null,
  };
  if (body.kind === 'administrator-acting') {
    return { ...none, accountId: body.accountId, startsOn: body.startedAt, endsOn: body.endsAt, reason: body.reason };
  }
  // A password notice keeps its fields as JSON, as the newer kinds do (ADR 128).
  if (body.kind === 'password-reset') {
    const rest = { accountId: body.accountId, token: body.token, expiresAt: body.expiresAt };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  // The temporary password travels in the notice as a reset's token does, until it is sent (ADR 237).
  if (body.kind === 'trip-invitation') {
    const rest = {
      accountId: body.accountId,
      invitedByName: body.invitedByName,
      tripName: body.tripName,
      invitationUrl: body.invitationUrl,
      temporaryPassword: body.temporaryPassword,
      expiresAt: body.expiresAt,
    };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'monthly-donation-interrupted') {
    const rest = { accountId: body.accountId, amount: body.amount };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'invoice-awaiting-host') {
    const rest = { hostId: body.hostId, bookingId: body.bookingId };
    return { ...none, hostId: body.hostId, bookingId: body.bookingId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'invoice-issued') {
    const rest = { accountId: body.accountId, bookingId: body.bookingId, number: body.number };
    return { ...none, accountId: body.accountId, bookingId: body.bookingId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'deposit-hold-failed') {
    const rest = {
      accountId: body.accountId,
      bookingId: body.bookingId,
      side: body.side,
      amount: body.amount,
      currency: body.currency,
    };
    // Its booking stays in the JSON alone: a booking owes one per side and per failed hold, not one per kind.
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'telling-given-up') {
    const rest = {
      accountId: body.accountId,
      establishmentId: body.establishmentId,
      bookingId: body.bookingId,
      subject: body.subject,
    };
    // Its booking stays in the JSON alone: a booking owes one per subject and per account, not one per kind.
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'guide-voiced') {
    const rest = {
      accountId: body.accountId,
      tripId: body.tripId,
      visitId: body.visitId,
      guideId: body.guideId,
      title: body.title,
      steps: body.steps,
      guideUrl: body.guideUrl,
    };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'visit-reminder') {
    const rest = {
      accountId: body.accountId,
      tripId: body.tripId,
      visitId: body.visitId,
      title: body.title,
      place: body.place,
      day: body.day,
      time: body.time,
      minutes: body.minutes,
      tripUrl: body.tripUrl,
    };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'feature-reservation-ending') {
    const rest = {
      accountId: body.accountId,
      feature: body.feature,
      description: body.description,
      until: body.until,
    };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'welcome') {
    const rest = { accountId: body.accountId, on: body.on };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'terms-announced') {
    const rest = { accountId: body.accountId, termsVersion: body.termsVersion, effectiveAt: body.effectiveAt };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  // A decision of Moderation's, a suspension and a reinstatement keep their fields as JSON, as the newer kinds do (ADR 154).
  if (body.kind === 'moderation-decided') {
    const rest = {
      accountId: body.accountId,
      role: body.role,
      reportId: body.reportId,
      subject: body.subject,
      subjectId: body.subjectId,
      outcome: body.outcome,
      note: body.note,
      appealUntil: body.appealUntil,
    };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (isAccountSuspensionNotice(body)) {
    const rest = { accountId: body.accountId, reason: body.reason, at: body.at };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'listing-reinstated') {
    const rest = { hostId: body.hostId, listingId: body.listingId, title: body.title, note: body.note, at: body.at };
    return { ...none, hostId: body.hostId, listingId: body.listingId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'password-changed') {
    const rest = { accountId: body.accountId, at: body.at };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'bank-details-changed') {
    const rest = { accountId: body.accountId, ibanEnding: body.ibanEnding, at: body.at };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'host-debt-incurred') {
    const rest = {
      accountId: body.accountId,
      bookingId: body.bookingId,
      amount: body.amount,
      currency: body.currency,
      owed: body.owed,
    };
    // Its booking stays in the JSON alone: a booking may owe one per refund, not one per kind.
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'email-changed') {
    const rest = { accountId: body.accountId, previousEmail: body.previousEmail, email: body.email, at: body.at };
    return { ...none, accountId: body.accountId, bodyJson: JSON.stringify(rest) };
  }
  // An outside calendar's health keeps its fields as JSON, as the newer kinds do (the calendar-sync-health storm).
  if (isOutsideCalendarNotice(body)) {
    const rest = {
      hostId: body.hostId,
      listingId: body.listingId,
      url: body.url,
      reason: body.reason,
      lastAnsweredAt: body.lastAnsweredAt,
    };
    return { ...none, hostId: body.hostId, listingId: body.listingId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'setting-proposal-decided') {
    const rest = {
      hostId: body.hostId,
      listingId: body.listingId,
      title: body.title,
      wording: body.wording,
      outcome: body.outcome,
      setting: body.setting,
      labels: body.labels,
      reason: body.reason,
    };
    return { ...none, hostId: body.hostId, listingId: body.listingId, bodyJson: JSON.stringify(rest) };
  }
  // Who cancelled a stay and its days, told to the party that did not cancel, are kept as JSON (the cancellation-notices storm).
  if (body.kind === 'booking-cancelled' && body.by) {
    const rest = {
      accountId: body.accountId,
      bookingId: body.bookingId,
      by: body.by,
      checkIn: body.checkIn,
      checkOut: body.checkOut,
    };
    return { ...none, accountId: body.accountId, bookingId: body.bookingId, bodyJson: JSON.stringify(rest) };
  }
  // A request withdrawn, told to its host with the stay's days (the withdraw-a-request storm), is kept as JSON.
  if (body.kind === 'booking-withdrawn') {
    const rest = { hostId: body.hostId, bookingId: body.bookingId, checkIn: body.checkIn, checkOut: body.checkOut };
    return { ...none, hostId: body.hostId, bookingId: body.bookingId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'host-booking-cancelled') {
    const rest = {
      hostId: body.hostId,
      bookingId: body.bookingId,
      by: body.by,
      checkIn: body.checkIn,
      checkOut: body.checkOut,
    };
    return { ...none, hostId: body.hostId, bookingId: body.bookingId, bodyJson: JSON.stringify(rest) };
  }
  // The reminder to pay, and the time left to pay of a stay confirmed at once, are kept as JSON (the payment-deadline storm).
  if (body.kind === 'payment-reminder') {
    const rest = { accountId: body.accountId, bookingId: body.bookingId, payWithinMinutes: body.payWithinMinutes };
    return { ...none, accountId: body.accountId, bookingId: body.bookingId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'booking-confirmed' && awaitsPayment(body)) {
    const rest = {
      hostId: body.hostId,
      bookingId: body.bookingId,
      ...(typeof body.payWithinMinutes === 'number' && { payWithinMinutes: body.payWithinMinutes }),
      ...(body.awaitingPayment && { awaitingPayment: true }),
      ...(body.checkIn && { checkIn: body.checkIn }),
      ...(body.checkOut && { checkOut: body.checkOut }),
      ...(body.dueBy && { dueBy: body.dueBy }),
      ...(body.timeZone && { timeZone: body.timeZone }),
    };
    return { ...none, hostId: body.hostId, bookingId: body.bookingId, bodyJson: JSON.stringify(rest) };
  }
  if (body.kind === 'stay-paid') {
    return {
      ...none,
      hostId: body.hostId,
      bookingId: body.bookingId,
      startsOn: body.checkIn,
      endsOn: body.checkOut,
      releasedBy: body.releasedBy ?? null,
      timeZone: body.timeZone ?? null,
    };
  }
  if (body.kind === 'payment-confirmed') {
    return {
      ...none,
      accountId: body.accountId,
      bookingId: body.bookingId,
      amount: body.amount,
      currency: body.currency,
      paidAt: body.paidAt,
      startsOn: body.checkIn,
      endsOn: body.checkOut,
      timeZone: body.timeZone,
    };
  }
  if (body.kind === 'arrival-instructions') {
    return {
      ...none,
      accountId: body.accountId,
      bookingId: body.bookingId,
      startsOn: body.arrivesAt,
      timeZone: body.timeZone,
      instructions: body.instructions,
    };
  }
  if (body.kind === 'calendar-conflict') {
    return {
      ...none,
      hostId: body.hostId,
      bookingId: body.bookingId,
      listingId: body.listingId,
      calendarUrl: body.url,
      eventUid: body.uid,
      startsOn: body.from,
      endsOn: body.to,
    };
  }
  // A message's notice, to a party of a conversation or to an administrator (ADR 153): the one body that names a conversation.
  if ('conversationId' in body) {
    return { ...none, accountId: body.accountId, conversationId: body.conversationId };
  }
  if (body.kind === 'email-verification') {
    return { ...none, accountId: body.accountId, email: body.email, code: body.code };
  }
  // A cancellation, or what became of a request: told to the traveller about the booking.
  if ('accountId' in body) {
    return { ...none, bookingId: body.bookingId, accountId: body.accountId };
  }
  return { ...none, hostId: body.hostId, bookingId: body.bookingId };
}

/** A suspension's notice or a reinstatement's: a guard, since a kind of two values does not narrow the body by itself. */
function isAccountSuspensionNotice(body: NoticeBody): body is AccountSuspensionNoticeBody {
  return body.kind === 'account-suspended' || body.kind === 'account-reinstated';
}

/** An outside calendar's notice, of either kind: a guard, since a kind of two values does not narrow the body by itself. */
function isOutsideCalendarNotice(body: NoticeBody): body is OutsideCalendarNoticeBody {
  return body.kind === 'outside-calendar-stopped' || body.kind === 'outside-calendar-answering';
}

/** The body is rebuilt in the field order it is sent in, so the service receives the same JSON every time. */
export function toSnapshot(row: NoticeRow): NoticeSnapshot {
  const lang = row.lang;
  if (
    row.kind === 'password-reset' ||
    row.kind === 'trip-invitation' ||
    row.kind === 'password-changed' ||
    row.kind === 'bank-details-changed' ||
    row.kind === 'host-debt-incurred' ||
    row.kind === 'email-changed' ||
    row.kind === 'monthly-donation-interrupted' ||
    row.kind === 'invoice-awaiting-host' ||
    row.kind === 'invoice-issued' ||
    row.kind === 'payment-reminder' ||
    (row.kind === 'booking-confirmed' && row.body_json !== null) ||
    (row.kind === 'booking-cancelled' && row.body_json !== null) ||
    row.kind === 'host-booking-cancelled' ||
    row.kind === 'booking-withdrawn' ||
    row.kind === 'deposit-hold-failed' ||
    row.kind === 'telling-given-up' ||
    row.kind === 'feature-reservation-ending' ||
    row.kind === 'guide-voiced' ||
    row.kind === 'visit-reminder' ||
    row.kind === 'welcome' ||
    row.kind === 'terms-announced' ||
    row.kind === 'moderation-decided' ||
    row.kind === 'account-suspended' ||
    row.kind === 'account-reinstated' ||
    row.kind === 'listing-reinstated' ||
    row.kind === 'outside-calendar-stopped' ||
    row.kind === 'outside-calendar-answering'
  ) {
    const fields = JSON.parse(row.body_json!) as Record<string, string | number | boolean | null>;
    return {
      id: row.id,
      kind: row.kind,
      ...fields,
      lang,
      acceptedAt: row.accepted_at,
      version: row.version,
    } as NoticeSnapshot;
  }
  if (row.kind === 'setting-proposal-decided') {
    const fields = JSON.parse(row.body_json!) as Omit<SettingProposalNoticeBody, 'kind' | 'lang'>;
    return {
      id: row.id,
      kind: 'setting-proposal-decided',
      ...fields,
      lang,
      acceptedAt: row.accepted_at,
      version: row.version,
    };
  }
  const body: NoticeBody =
    row.kind === 'stay-paid'
      ? {
          kind: 'stay-paid',
          hostId: row.host_id!,
          bookingId: row.booking_id!,
          checkIn: row.starts_on!,
          checkOut: row.ends_on!,
          ...(row.released_by !== null || row.time_zone !== null
            ? { releasedBy: row.released_by, timeZone: row.time_zone }
            : {}),
          lang,
        }
      : row.kind === 'payment-confirmed'
        ? {
            kind: 'payment-confirmed',
            accountId: row.account_id!,
            bookingId: row.booking_id!,
            amount: row.amount!,
            currency: row.currency!,
            paidAt: row.paid_at!,
            checkIn: row.starts_on!,
            checkOut: row.ends_on!,
            timeZone: row.time_zone,
            lang,
          }
        : row.kind === 'arrival-instructions'
          ? {
              kind: 'arrival-instructions',
              accountId: row.account_id!,
              bookingId: row.booking_id!,
              arrivesAt: row.starts_on!,
              timeZone: row.time_zone!,
              instructions: row.instructions,
              lang,
            }
          : row.kind === 'administrator-acting'
            ? {
                kind: 'administrator-acting',
                accountId: row.account_id!,
                startedAt: row.starts_on!,
                endsAt: row.ends_on!,
                reason: row.reason!,
                lang,
              }
            : row.kind === 'message' || row.kind === 'team-message'
              ? { kind: row.kind, accountId: row.account_id!, conversationId: row.conversation_id!, lang }
              : row.kind === 'booking-cancelled' ||
                  row.kind === 'booking-accepted' ||
                  row.kind === 'booking-declined' ||
                  row.kind === 'booking-expired'
                ? { kind: row.kind, accountId: row.account_id!, bookingId: row.booking_id!, lang }
                : row.kind === 'email-verification'
                  ? { kind: 'email-verification', accountId: row.account_id!, email: row.email!, code: row.code!, lang }
                  : row.kind === 'calendar-conflict'
                    ? {
                        kind: 'calendar-conflict',
                        hostId: row.host_id!,
                        bookingId: row.booking_id!,
                        listingId: row.listing_id!,
                        url: row.calendar_url!,
                        uid: row.event_uid!,
                        from: row.starts_on!,
                        to: row.ends_on!,
                        lang,
                      }
                    : {
                        kind: row.kind as 'booking-confirmed' | 'booking-requested' | 'booking-lapsed',
                        hostId: row.host_id!,
                        bookingId: row.booking_id!,
                        lang,
                      };
  return {
    id: row.id,
    ...body,
    acceptedAt: row.accepted_at,
    version: row.version,
  } as NoticeSnapshot;
}
