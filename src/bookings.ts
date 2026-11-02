import { randomUUID } from 'node:crypto';
import { FastifyInstance, FastifyRequest } from 'fastify';
import { daysBetween, isDate, iso, today } from './dates';
import { all, Database, one, Row, run, transaction } from './db';
import { bodyOf, Caller, forbidden, integer, notAllowed, notFound, signedIn, string } from './http';
import { accessTo, DEFAULT_HOUSE_RULES, findListing, HouseRules, houseRulesOf, RUNNING, takenNights } from './listings';
import { lapseIfOverdue, openPayment, paymentOf, refundCancellation, refundOf } from './money';
import { assessStay, Line } from './stays';

export type { Line } from './stays';

export interface Settings {
  quoteTtlSeconds: number;
  requestTtlSeconds: number;
  /** Whether new bookings send their host a notice (request 10). */
  notify: boolean;
  /** Called after a booking is recorded with its notice. */
  onNotice: () => void;
  /** How long a confirmed booking has to be paid (request 30). */
  paymentTtlSeconds: number;
  /** Wakes the work that moves money (request 30), after a refund was recorded. */
  onMoney: () => void;
}

/**
 * What a cancellation makes refundable: the tourist tax always; the host's lines in full when the host
 * cancels, and by the policy and the days left before the check-in when the traveller does.
 */
export function refundable(lines: Line[], policy: string, by: 'host' | 'traveller', daysBefore: number): number {
  const sum = (kind: Line['for']) => lines.filter(line => line.for === kind).reduce((t, line) => t + line.amount, 0);
  const host = sum('host');
  const external = sum('external');
  if (by === 'host') return host + external;
  let share: 'all' | 'half' | 'none' = 'none';
  if (policy === 'flexible') share = daysBefore >= 1 ? 'all' : 'none';
  if (policy === 'moderate') share = daysBefore >= 5 ? 'all' : daysBefore >= 1 ? 'half' : 'none';
  if (policy === 'strict') share = daysBefore >= 7 ? 'half' : 'none';
  const hostPart = share === 'all' ? host : share === 'half' ? Math.floor(host / 2) : 0;
  return hostPart + external;
}

/** A booking's status as it reads now: a request nobody decided in time is expired. */
export const statusOf = (row: Row, now = Date.now()) =>
  row.status === 'requested' && Number(row.expires_at) <= now ? 'expired' : String(row.status);

/** The house rules a quote or a booking was given under; one given before request 11 had the defaults. */
const rulesOf = (row: Row): HouseRules =>
  row.house_rules ? (JSON.parse(String(row.house_rules)) as HouseRules) : DEFAULT_HOUSE_RULES;

/** Each night of a quote's or a booking's stay at its price (request 44); none kept before then. */
const nightlyPricesOf = (row: Row) =>
  row.nightly_prices ? (JSON.parse(String(row.nightly_prices)) as { date: string; price: number }[]) : [];

export const BOOKING = `SELECT b.*, t.email AS traveller_email, h.email AS host_email FROM bookings b
  JOIN accounts t ON t.id = b.traveller_id JOIN accounts h ON h.id = b.host_id`;

export async function presentBooking(db: Database, row: Row, viewer: Caller) {
  const status = statusOf(row);
  const refund = status === 'cancelled' || status === 'lapsed' ? await refundOf(db, row) : undefined;
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(String(row.lines)) as Line[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    status,
    houseRules: rulesOf(row),
    nightlyPrices: nightlyPricesOf(row),
    createdAt: iso(Number(row.created_at)),
    ...(status === 'requested' && { expiresAt: iso(Number(row.expires_at)) }),
    ...(status === 'cancelled' && {
      cancellation: { by: row.cancelled_by, at: iso(Number(row.cancelled_at)), refundable: row.refundable },
    }),
    ...(refund && { refund }),
    // A cancelled booking was confirmed first: only a confirmed booking is cancelled.
    ...((status === 'confirmed' || status === 'cancelled') && {
      // A closed account's contact is never shown (request 50).
      contact: contactOf(viewer.id === row.traveller_id ? row.host_email : row.traveller_email),
    }),
    payment: await paymentOf(db, row),
  };
}

/** Presents each booking of `rows`, in order. */
export const presentBookings = (db: Database, rows: Row[], viewer: Caller) =>
  Promise.all(rows.map(row => presentBooking(db, row, viewer)));

/**
 * The booking, and what the caller is to it: its traveller, or someone who manages or reads its
 * listing (its host); a 404 for anyone else.
 */
export async function visibleBooking(db: Database, id: string, caller: Caller) {
  const row = await one(db, `${BOOKING} WHERE b.id = ?`, id);
  if (!row) throw notFound();
  const listing = await findListing(db, String(row.listing_id));
  const access = listing ? await accessTo(db, listing, caller) : undefined;
  if (row.traveller_id !== caller.id && !access) throw notFound();
  return { row, traveller: row.traveller_id === caller.id, access };
}

const contactOf = (email: unknown) => (email ? { email } : null);

/** A booking's history (request 9), a request nobody decided in time ending `expired`. */
export async function historyOf(db: Database, booking: Row) {
  const history = (
    await all(
      db,
      'SELECT status, by_account, at FROM booking_history WHERE booking_id = ? ORDER BY seq',
      String(booking.id),
    )
  ).map(row => ({
    status: String(row.status),
    by: (row.by_account as string | null) ?? null,
    at: iso(Number(row.at)),
  }));
  if (statusOf(booking) === 'expired')
    history.push({ status: 'expired', by: null, at: iso(Number(booking.expires_at)) });
  return history;
}

/** Every version of the conditions a booking was under (requests 19 and 25). */
export const conditionsOf = async (db: Database, bookingId: string) =>
  (await all(db, 'SELECT * FROM booking_conditions WHERE booking_id = ? ORDER BY version', bookingId)).map(row => ({
    version: row.version,
    since: iso(Number(row.since)),
    by: row.by_account,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    lines: JSON.parse(String(row.lines)) as Line[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    houseRules: rulesOf(row),
  }));

export function presentQuote(row: Row) {
  return {
    id: row.id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    nights: row.nights,
    lines: JSON.parse(String(row.lines)) as Line[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    validUntil: iso(Number(row.valid_until)),
    houseRules: rulesOf(row),
    nightlyPrices: nightlyPricesOf(row),
    code: row.code ?? null,
  };
}

const record = async (db: Database, bookingId: string, status: string, by: string | null, at: number) =>
  run(
    db,
    'INSERT INTO booking_history (booking_id, status, by_account, at) VALUES (?, ?, ?, ?)',
    bookingId,
    status,
    by,
    at,
  );

/** Keeps a version of the conditions a booking is under (requests 19 and 25): a version never changes. */
async function keepConditions(db: Database, bookingId: string, by: string, since: number) {
  await run(
    db,
    `INSERT INTO booking_conditions (booking_id, version, since, by_account, check_in, check_out, guests, lines, total,
       cancellation_policy, house_rules)
     SELECT id, (SELECT COUNT(*) + 1 FROM booking_conditions WHERE booking_id = ?), ?, ?, check_in, check_out, guests,
       lines, total, cancellation_policy, house_rules FROM bookings WHERE id = ?`,
    bookingId,
    since,
    by,
    bookingId,
  );
}

export function bookingRoutes(app: FastifyInstance, db: Database, settings: Settings) {
  const traveller = async (request: FastifyRequest) => {
    const caller = await signedIn(db, request);
    if (!caller.roles.includes('traveller')) throw forbidden('not-a-traveller');
    return caller;
  };

  app.post('/quotes', async (request, reply) => {
    const caller = await traveller(request);
    const body = bodyOf(request);
    const listingId = string(body, 'listingId');
    const checkIn = string(body, 'checkIn');
    const checkOut = string(body, 'checkOut');
    const guests = integer(body, 'guests');
    const code = body.code === undefined || body.code === null ? undefined : string(body, 'code');
    if (!isDate(checkIn) || !isDate(checkOut)) throw notAllowed('invalid-date');
    const now = Date.now();
    const { listing, nights, lines, total, nightlyPrices, ...promotion } = await assessStay(
      db,
      caller,
      { listingId, checkIn, checkOut, guests },
      { now, code },
    );
    const id = randomUUID();
    await transaction(
      db,
      async () =>
        await run(
          db,
          `INSERT INTO quotes (id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
           cancellation_policy, valid_until, created_at, house_rules, nightly_prices, code, code_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id,
          caller.id,
          listingId,
          checkIn,
          checkOut,
          guests,
          nights,
          JSON.stringify(lines),
          total,
          String(listing.cancellation_policy),
          now + settings.quoteTtlSeconds * 1000,
          now,
          JSON.stringify(houseRulesOf(listing)),
          JSON.stringify(nightlyPrices),
          promotion.code,
          promotion.codeId,
        ),
    );
    return reply.code(201).send({ id });
  });

  app.get('/quotes/:id', async request => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    const row = await one(db, 'SELECT * FROM quotes WHERE id = ?', id);
    if (!row || row.traveller_id !== caller.id) throw notFound();
    return presentQuote(row);
  });

  app.post('/bookings', async (request, reply) => {
    const caller = await traveller(request);
    const quoteId = string(bodyOf(request), 'quoteId');
    const header = request.headers['idempotency-key'];
    const key = typeof header === 'string' && header !== '' ? header : null;
    const outcome = await transaction(db, async () => {
      if (key) {
        const earlier = await one(
          db,
          'SELECT id FROM bookings WHERE traveller_id = ? AND idempotency_key = ?',
          caller.id,
          key,
        );
        if (earlier) return { id: String(earlier.id), replayed: true };
      }
      const now = Date.now();
      const quote = await one(db, 'SELECT * FROM quotes WHERE id = ?', quoteId);
      if (!quote || quote.traveller_id !== caller.id) throw notFound();
      if (now > Number(quote.valid_until)) throw notAllowed('quote-expired');
      const listing = await findListing(db, String(quote.listing_id));
      if (!listing || listing.status !== 'published') throw notAllowed('listing-not-published');
      const [checkIn, checkOut] = [String(quote.check_in), String(quote.check_out)];
      // A hold takes its nights for everyone but its traveller (request 20), even with a quote given before it.
      if ((await takenNights(db, String(listing.id), checkIn, checkOut, now, { viewer: caller.id })).size > 0)
        throw notAllowed('nights-taken');
      const requested = listing.booking_mode === 'request';
      const id = randomUUID();
      await run(
        db,
        `INSERT INTO bookings (id, listing_id, traveller_id, host_id, quote_id, check_in, check_out, guests, lines, total,
           cancellation_policy, status, expires_at, idempotency_key, created_at, house_rules, due_by, nightly_prices)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        String(listing.id),
        caller.id,
        String(listing.host_id),
        quoteId,
        checkIn,
        checkOut,
        Number(quote.guests),
        String(quote.lines),
        Number(quote.total),
        String(quote.cancellation_policy),
        requested ? 'requested' : 'confirmed',
        requested ? now + settings.requestTtlSeconds * 1000 : null,
        key,
        now,
        (quote.house_rules as string | null) ?? null,
        // A booking confirmed at once owes its total from now (request 27); a request once accepted.
        requested ? null : now + settings.paymentTtlSeconds * 1000,
        (quote.nightly_prices as string | null) ?? null,
      );
      // A booking made from a quote with a code uses one use of it; the last one is used once (request 43).
      if (quote.code_id) {
        const used = await run(
          db,
          'UPDATE promotion_codes SET used = used + 1 WHERE id = ? AND used < uses',
          String(quote.code_id),
        );
        if (used === 0) throw notAllowed('code-used-up');
      }
      await record(db, id, requested ? 'requested' : 'confirmed', requested ? caller.id : null, now);
      await keepConditions(db, id, caller.id, now);
      // The traveller's holds that share a night with the stay are used up.
      await run(
        db,
        `UPDATE holds SET ended_at = ?, ended_how = 'used' WHERE traveller_id = ? AND listing_id = ? AND check_in < ?
           AND check_out > ? AND ${RUNNING}`,
        now,
        caller.id,
        String(listing.id),
        checkOut,
        checkIn,
        now,
      );
      if (settings.notify)
        await run(
          db,
          'INSERT INTO notices (id, booking_id, host_id, kind, next_attempt_at) VALUES (?, ?, ?, ?, ?)',
          randomUUID(),
          id,
          String(listing.host_id),
          requested ? 'booking-requested' : 'booking-confirmed',
          now,
        );
      return { id, replayed: false };
    });
    if (!outcome.replayed && settings.notify) settings.onNotice();
    return reply.code(outcome.replayed ? 200 : 201).send({ id: outcome.id });
  });

  app.get('/bookings/mine', async request => {
    const caller = await signedIn(db, request);
    const rows = await all(db, `${BOOKING} WHERE b.traveller_id = ? ORDER BY b.created_at DESC, b.seq DESC`, caller.id);
    return presentBookings(db, rows, caller);
  });

  app.get('/listings/:id/bookings', async request => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    const listing = await findListing(db, id);
    if (!listing || !(await accessTo(db, listing, caller))) throw notFound();
    const rows = await all(db, `${BOOKING} WHERE b.listing_id = ? ORDER BY b.created_at DESC, b.seq DESC`, id);
    return presentBookings(db, rows, caller);
  });

  app.get('/bookings/:id', async request => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    return presentBooking(db, (await visibleBooking(db, id, caller)).row, caller);
  });

  app.get('/bookings/:id/history', async request => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    return historyOf(db, (await visibleBooking(db, id, caller)).row);
  });

  /** The host decides a request that is still waiting. */
  const decide =
    (decision: 'confirmed' | 'declined') =>
    async (request: FastifyRequest, reply: { code: (n: number) => { send: () => unknown } }) => {
      const caller = await signedIn(db, request);
      const { id } = request.params as { id: string };
      await transaction(db, async () => {
        const { row: booking, access } = await visibleBooking(db, id, caller);
        if (access !== 'manage') throw forbidden('not-the-host');
        if (statusOf(booking) !== 'requested') throw notAllowed('not-waiting');
        const now = Date.now();
        await run(
          db,
          'UPDATE bookings SET status = ?, expires_at = NULL, due_by = ? WHERE id = ?',
          decision,
          decision === 'confirmed' ? now + settings.paymentTtlSeconds * 1000 : null,
          id,
        );
        await record(db, id, decision, caller.id, now);
      });
      return reply.code(204).send();
    };
  app.post('/bookings/:id/accept', decide('confirmed'));
  app.post('/bookings/:id/decline', decide('declined'));

  app.post('/bookings/:id/cancel', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    await transaction(db, async () => {
      // A booking unpaid past its deadline has lapsed, and is no longer cancelled or changed (request 30).
      await lapseIfOverdue(db, id);
      const { row: booking, traveller, access } = await visibleBooking(db, id, caller);
      if (!traveller && access !== 'manage') throw forbidden('not-the-traveller-or-the-host');
      if (statusOf(booking) !== 'confirmed') throw notAllowed('not-confirmed');
      const by = traveller ? 'traveller' : 'host';
      const now = Date.now();
      const amount = refundable(
        JSON.parse(String(booking.lines)) as Line[],
        String(booking.cancellation_policy),
        by,
        daysBetween(today(now), String(booking.check_in)),
      );
      await run(
        db,
        `UPDATE bookings SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, refundable = ? WHERE id = ?`,
        by,
        now,
        amount,
        id,
      );
      await record(db, id, 'cancelled', caller.id, now);
      await refundCancellation(db, id);
    });
    settings.onMoney();
    return reply.code(204).send();
  });

  app.post('/bookings/:id/change-dates', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    const body = bodyOf(request);
    const checkIn = string(body, 'checkIn');
    const checkOut = string(body, 'checkOut');
    if (!isDate(checkIn) || !isDate(checkOut)) throw notAllowed('invalid-date');
    await transaction(db, async () => {
      await lapseIfOverdue(db, id);
      const { row: booking, traveller } = await visibleBooking(db, id, caller);
      if (!traveller) throw forbidden('not-the-traveller');
      if (statusOf(booking) !== 'confirmed') throw notAllowed('not-confirmed');
      // A booking whose payment is under way or paid keeps its dates (request 27).
      if (booking.payment_id || (await openPayment(db, id))) throw notAllowed('payment-under-way');
      const now = Date.now();
      // Priced and refused as a quote for the new dates would be; the booking's own nights count as its own.
      const { lines, total, nightlyPrices } = await assessStay(
        db,
        caller,
        { listingId: String(booking.listing_id), checkIn, checkOut, guests: Number(booking.guests) },
        { now, exceptBooking: id },
      );
      await run(
        db,
        'UPDATE bookings SET check_in = ?, check_out = ?, lines = ?, total = ?, nightly_prices = ? WHERE id = ?',
        checkIn,
        checkOut,
        JSON.stringify(lines),
        total,
        JSON.stringify(nightlyPrices),
        id,
      );
      await record(db, id, 'changed', caller.id, now);
      await keepConditions(db, id, caller.id, now);
    });
    return reply.code(204).send();
  });

  app.get('/bookings/:id/conditions', async request => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    await visibleBooking(db, id, caller);
    return conditionsOf(db, id);
  });

  app.get('/quotes/mine', async request => {
    const caller = await signedIn(db, request);
    const now = Date.now();
    return (
      await all(db, 'SELECT * FROM quotes WHERE traveller_id = ? ORDER BY created_at DESC, seq DESC', caller.id)
    ).map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      total: row.total,
      validUntil: iso(Number(row.valid_until)),
      // Valid until its time has passed, booked or not (request 25).
      valid: now <= Number(row.valid_until),
    }));
  });
}
