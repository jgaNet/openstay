import { randomUUID } from 'node:crypto';
import { FastifyInstance, FastifyRequest } from 'fastify';
import { daysBetween, isDate, iso, today } from './dates';
import { all, Database, one, Row, run, transaction } from './db';
import { bodyOf, Caller, forbidden, integer, notAllowed, notFound, signedIn, string } from './http';
import { DEFAULT_HOUSE_RULES, findListing, HouseRules, houseRulesOf, takenNights } from './listings';

export interface Line {
  label: string;
  for: 'host' | 'external' | 'platform';
  amount: number;
}

export interface Settings {
  quoteTtlSeconds: number;
  requestTtlSeconds: number;
  /** Whether new bookings send their host a notice (request 10). */
  notify: boolean;
  /** Called after a booking is recorded with its notice. */
  onNotice: () => void;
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
const statusOf = (row: Row, now = Date.now()) =>
  row.status === 'requested' && Number(row.expires_at) <= now ? 'expired' : String(row.status);

/** The house rules a quote or a booking was given under; one given before request 11 had the defaults. */
const rulesOf = (row: Row): HouseRules =>
  row.house_rules ? (JSON.parse(String(row.house_rules)) as HouseRules) : DEFAULT_HOUSE_RULES;

const BOOKING = `SELECT b.*, t.email AS traveller_email, h.email AS host_email FROM bookings b
  JOIN accounts t ON t.id = b.traveller_id JOIN accounts h ON h.id = b.host_id`;

function present(row: Row, viewer: Caller) {
  const status = statusOf(row);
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
    createdAt: iso(Number(row.created_at)),
    ...(status === 'requested' && { expiresAt: iso(Number(row.expires_at)) }),
    ...(status === 'cancelled' && {
      cancellation: { by: row.cancelled_by, at: iso(Number(row.cancelled_at)), refundable: row.refundable },
      refund: { amount: row.refundable, status: 'owed' },
    }),
    // A cancelled booking was confirmed first: only a confirmed booking is cancelled.
    ...((status === 'confirmed' || status === 'cancelled') && {
      contact: { email: viewer.id === row.host_id ? row.traveller_email : row.host_email },
    }),
  };
}

function presentQuote(row: Row) {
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
  };
}

const record = (db: Database, bookingId: string, status: string, by: string | null, at: number) =>
  run(
    db,
    'INSERT INTO booking_history (booking_id, status, by_account, at) VALUES (?, ?, ?, ?)',
    bookingId,
    status,
    by,
    at,
  );

export function bookingRoutes(app: FastifyInstance, db: Database, settings: Settings) {
  const traveller = (request: FastifyRequest) => {
    const caller = signedIn(db, request);
    if (!caller.roles.includes('traveller')) throw forbidden('not-a-traveller');
    return caller;
  };

  /** The booking, when the caller is its traveller or its host; a 404 otherwise. */
  const visibleBooking = (id: string, caller: Caller) => {
    const row = one(db, `${BOOKING} WHERE b.id = ?`, id);
    if (!row || (row.traveller_id !== caller.id && row.host_id !== caller.id)) throw notFound();
    return row;
  };

  app.post('/quotes', async (request, reply) => {
    const caller = traveller(request);
    const body = bodyOf(request);
    const listingId = string(body, 'listingId');
    const checkIn = string(body, 'checkIn');
    const checkOut = string(body, 'checkOut');
    const guests = integer(body, 'guests');
    if (!isDate(checkIn) || !isDate(checkOut)) throw notAllowed('invalid-date');
    if (checkOut <= checkIn) throw notAllowed('no-night');
    if (guests < 1) throw notAllowed('invalid-guests');
    const now = Date.now();
    if (checkIn < today(now)) throw notAllowed('check-in-in-the-past');
    const listing = findListing(db, listingId);
    if (!listing || (listing.status !== 'published' && listing.host_id !== caller.id)) throw notFound();
    if (listing.host_id === caller.id) throw notAllowed('own-listing');
    if (listing.status !== 'published') throw notAllowed('listing-not-published');
    if (guests > Number(listing.capacity)) throw notAllowed('too-many-guests');
    const nights = daysBetween(checkIn, checkOut);
    if (nights < Number(listing.min_nights) || nights > Number(listing.max_nights)) throw notAllowed('stay-length');
    if (takenNights(db, listingId, checkIn, checkOut, now).size > 0) throw notAllowed('nights-taken');
    const lines: Line[] = [
      { label: 'Nights', for: 'host', amount: nights * Number(listing.nightly_price) },
      { label: 'Cleaning fee', for: 'host', amount: Number(listing.cleaning_fee) },
      {
        label: 'Tourist tax, collected for the city',
        for: 'external',
        amount: guests * nights * Number(listing.tourist_tax),
      },
      { label: "OpenStay's share", for: 'platform', amount: 0 },
    ];
    const id = randomUUID();
    transaction(db, () =>
      run(
        db,
        `INSERT INTO quotes (id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
           cancellation_policy, valid_until, created_at, house_rules) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        id,
        caller.id,
        listingId,
        checkIn,
        checkOut,
        guests,
        nights,
        JSON.stringify(lines),
        lines.reduce((total, line) => total + line.amount, 0),
        String(listing.cancellation_policy),
        now + settings.quoteTtlSeconds * 1000,
        now,
        JSON.stringify(houseRulesOf(listing)),
      ),
    );
    return reply.code(201).send({ id });
  });

  app.get('/quotes/:id', async request => {
    const caller = signedIn(db, request);
    const { id } = request.params as { id: string };
    const row = one(db, 'SELECT * FROM quotes WHERE id = ?', id);
    if (!row || row.traveller_id !== caller.id) throw notFound();
    return presentQuote(row);
  });

  app.post('/bookings', async (request, reply) => {
    const caller = traveller(request);
    const quoteId = string(bodyOf(request), 'quoteId');
    const header = request.headers['idempotency-key'];
    const key = typeof header === 'string' && header !== '' ? header : null;
    const outcome = transaction(db, () => {
      if (key) {
        const earlier = one(
          db,
          'SELECT id FROM bookings WHERE traveller_id = ? AND idempotency_key = ?',
          caller.id,
          key,
        );
        if (earlier) return { id: String(earlier.id), replayed: true };
      }
      const now = Date.now();
      const quote = one(db, 'SELECT * FROM quotes WHERE id = ?', quoteId);
      if (!quote || quote.traveller_id !== caller.id) throw notFound();
      if (now > Number(quote.valid_until)) throw notAllowed('quote-expired');
      const listing = findListing(db, String(quote.listing_id));
      if (!listing || listing.status !== 'published') throw notAllowed('listing-not-published');
      const [checkIn, checkOut] = [String(quote.check_in), String(quote.check_out)];
      if (takenNights(db, String(listing.id), checkIn, checkOut, now).size > 0) throw notAllowed('nights-taken');
      const requested = listing.booking_mode === 'request';
      const id = randomUUID();
      run(
        db,
        `INSERT INTO bookings (id, listing_id, traveller_id, host_id, quote_id, check_in, check_out, guests, lines, total,
           cancellation_policy, status, expires_at, idempotency_key, created_at, house_rules)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      );
      record(db, id, requested ? 'requested' : 'confirmed', requested ? caller.id : null, now);
      if (settings.notify)
        run(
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
    const caller = signedIn(db, request);
    return all(db, `${BOOKING} WHERE b.traveller_id = ? ORDER BY b.created_at DESC, b.rowid DESC`, caller.id).map(row =>
      present(row, caller),
    );
  });

  app.get('/listings/:id/bookings', async request => {
    const caller = signedIn(db, request);
    const { id } = request.params as { id: string };
    const listing = findListing(db, id);
    if (!listing || listing.host_id !== caller.id) throw notFound();
    return all(db, `${BOOKING} WHERE b.listing_id = ? ORDER BY b.created_at DESC, b.rowid DESC`, id).map(row =>
      present(row, caller),
    );
  });

  app.get('/bookings/:id', async request => {
    const caller = signedIn(db, request);
    const { id } = request.params as { id: string };
    return present(visibleBooking(id, caller), caller);
  });

  app.get('/bookings/:id/history', async request => {
    const caller = signedIn(db, request);
    const { id } = request.params as { id: string };
    const booking = visibleBooking(id, caller);
    const history = all(
      db,
      'SELECT status, by_account, at FROM booking_history WHERE booking_id = ? ORDER BY seq',
      id,
    ).map(row => ({
      status: String(row.status),
      by: (row.by_account as string | null) ?? null,
      at: iso(Number(row.at)),
    }));
    if (statusOf(booking) === 'expired')
      history.push({ status: 'expired', by: null, at: iso(Number(booking.expires_at)) });
    return history;
  });

  /** The host decides a request that is still waiting. */
  const decide =
    (decision: 'confirmed' | 'declined') =>
    async (request: FastifyRequest, reply: { code: (n: number) => { send: () => unknown } }) => {
      const caller = signedIn(db, request);
      const { id } = request.params as { id: string };
      transaction(db, () => {
        const booking = visibleBooking(id, caller);
        if (booking.host_id !== caller.id) throw forbidden('not-the-host');
        if (statusOf(booking) !== 'requested') throw notAllowed('not-waiting');
        run(db, 'UPDATE bookings SET status = ?, expires_at = NULL WHERE id = ?', decision, id);
        record(db, id, decision, caller.id, Date.now());
      });
      return reply.code(204).send();
    };
  app.post('/bookings/:id/accept', decide('confirmed'));
  app.post('/bookings/:id/decline', decide('declined'));

  app.post('/bookings/:id/cancel', async (request, reply) => {
    const caller = signedIn(db, request);
    const { id } = request.params as { id: string };
    transaction(db, () => {
      const booking = visibleBooking(id, caller);
      if (statusOf(booking) !== 'confirmed') throw notAllowed('not-confirmed');
      const by = booking.host_id === caller.id ? 'host' : 'traveller';
      const now = Date.now();
      const amount = refundable(
        JSON.parse(String(booking.lines)) as Line[],
        String(booking.cancellation_policy),
        by,
        daysBetween(today(now), String(booking.check_in)),
      );
      run(
        db,
        `UPDATE bookings SET status = 'cancelled', cancelled_by = ?, cancelled_at = ?, refundable = ? WHERE id = ?`,
        by,
        now,
        amount,
        id,
      );
      record(db, id, 'cancelled', caller.id, now);
    });
    return reply.code(204).send();
  });
}
