import { randomUUID } from 'node:crypto';
import { FastifyInstance, FastifyRequest } from 'fastify';
import { addDays, daysBetween, isDate, nights, today, weekday, WEEKDAYS } from './dates';
import { all, Database, one, Row, run, transaction } from './db';
import {
  badShape,
  Body,
  bodyOf,
  boolean,
  Caller,
  decimal,
  forbidden,
  integer,
  maybeSignedIn,
  notAllowed,
  notFound,
  Refused,
  signedIn,
  string,
  strings,
} from './http';

export const POLICIES = ['flexible', 'moderate', 'strict'];
const MODES = ['instant', 'request'];
const MAX_RANGE = 365;
/** The amenities a listing may have (request 11), in the order they are shown. */
export const AMENITIES = ['wifi', 'kitchen', 'parking', 'washer', 'air-conditioning', 'heating', 'pool', 'workspace'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Amenities are kept as a bit each, in the order of the list. */
const amenityBits = (names: string[]) => names.reduce((bits, name) => bits | (1 << AMENITIES.indexOf(name)), 0);
const amenitiesOf = (bits: number) => AMENITIES.filter((_, index) => (bits & (1 << index)) !== 0);

export interface HouseRules {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** The house rules a listing states now. */
export const houseRulesOf = (row: Row): HouseRules => ({
  pets: Boolean(row.pets),
  smoking: Boolean(row.smoking),
  events: Boolean(row.events),
  checkInFrom: String(row.check_in_from),
  checkOutBefore: String(row.check_out_before),
});

/** The rules every listing had before its host could declare them (request 11). */
export const DEFAULT_HOUSE_RULES: HouseRules = {
  pets: false,
  smoking: false,
  events: false,
  checkInFrom: '15:00',
  checkOutBefore: '11:00',
};

/** A booking that holds its nights: confirmed, or a request still waiting at `now`. */
export const HOLDS = `(status = 'confirmed' OR (status = 'requested' AND expires_at > ?))`;
/** A traveller's hold that still runs at `now` (request 20). */
export const RUNNING = `(ended_at IS NULL AND expires_at > ?)`;

export function present(row: Row) {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy,
    status: row.status,
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
    bookingMode: row.booking_mode,
    amenities: amenitiesOf(Number(row.amenities)),
    houseRules: houseRulesOf(row),
    location:
      row.latitude === null || row.latitude === undefined
        ? null
        : { latitude: Number(row.latitude), longitude: Number(row.longitude) },
    discounts: { weeklyPercent: row.weekly_percent, monthlyPercent: row.monthly_percent },
    bookingWindow: { minNoticeDays: row.min_notice_days, maxAdvanceDays: row.max_advance_days },
    organisationId: row.organisation_id ?? null,
    arrivalDays: { checkInDays: daysOf(Number(row.check_in_days)), checkOutDays: daysOf(Number(row.check_out_days)) },
    extraGuests:
      row.extra_from_guests === null || row.extra_from_guests === undefined
        ? null
        : { fromGuests: Number(row.extra_from_guests), perGuestPerNight: Number(row.extra_per_guest) },
    lastMinute:
      row.last_minute_days === null || row.last_minute_days === undefined
        ? null
        : { withinDays: Number(row.last_minute_days), percent: Number(row.last_minute_percent) },
  };
}

/** Days of the week are kept as a bit each, from Monday. */
const dayBits = (names: string[]) => names.reduce((bits, name) => bits | (1 << WEEKDAYS.indexOf(name)), 0);
const daysOf = (bits: number) => WEEKDAYS.filter((_, index) => (bits & (1 << index)) !== 0);
/** Whether the listing lets a stay start (`check_in_days`) or end (`check_out_days`) on `date`. */
export const allowsDay = (listing: Row, column: 'check_in_days' | 'check_out_days', date: string) =>
  (Number(listing[column]) & (1 << weekday(date))) !== 0;

/** The price of each night in [from, to): its season's (request 15), or the listing's nightly price. */
export async function nightPrices(
  db: Database,
  listing: Row,
  from: string,
  to: string,
): Promise<{ date: string; nightlyPrice: number }[]> {
  const seasons = new Map<string, number>();
  for (const row of await all(
    db,
    'SELECT night, nightly_price FROM seasonal_prices WHERE listing_id = ? AND night >= ? AND night < ?',
    String(listing.id),
    from,
    to,
  ))
    seasons.set(String(row.night), Number(row.nightly_price));
  return nights(from, to).map(date => ({ date, nightlyPrice: seasons.get(date) ?? Number(listing.nightly_price) }));
}

/**
 * The nights in [from, to) that cannot be booked: blocked by the host, held by a booking, or held by
 * a traveller other than `viewer` (request 20). `exceptBooking` is a booking whose nights are not
 * counted (one whose dates change).
 */
export async function takenNights(
  db: Database,
  listingId: string,
  from: string,
  to: string,
  now = Date.now(),
  { viewer, exceptBooking }: { viewer?: string; exceptBooking?: string } = {},
): Promise<Set<string>> {
  const taken = new Set<string>();
  for (const row of await all(
    db,
    'SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?',
    listingId,
    from,
    to,
  ))
    taken.add(String(row.night));
  for (const row of await all(
    db,
    `SELECT check_in, check_out FROM bookings WHERE listing_id = ? AND check_in < ? AND check_out > ? AND ${HOLDS}
       AND id != ?`,
    listingId,
    to,
    from,
    now,
    exceptBooking ?? '',
  ))
    for (const night of nights(String(row.check_in), String(row.check_out)))
      if (night >= from && night < to) taken.add(night);
  for (const row of await all(
    db,
    `SELECT check_in, check_out FROM holds WHERE listing_id = ? AND check_in < ? AND check_out > ? AND ${RUNNING}
       AND traveller_id != ?`,
    listingId,
    to,
    from,
    now,
    viewer ?? '',
  ))
    for (const night of nights(String(row.check_in), String(row.check_out)))
      if (night >= from && night < to) taken.add(night);
  return taken;
}

export const findListing = (db: Database, id: string) => one(db, 'SELECT * FROM listings WHERE id = ?', id);

/** What the caller may do on a listing beyond what anyone may: manage it as its host, or read it. */
export type Access = 'manage' | 'read' | undefined;

/**
 * Its host manages a listing (and its host is its organisation's owner, request 23); on a listing of
 * an organisation, a manager manages it and a viewer reads it (request 24), as long as they are members.
 */
export async function accessTo(db: Database, listing: Row, caller?: Caller): Promise<Access> {
  if (!caller) return undefined;
  if (listing.host_id === caller.id) return 'manage';
  if (!listing.organisation_id) return undefined;
  const member = await one(
    db,
    'SELECT role FROM organisation_members WHERE organisation_id = ? AND account_id = ?',
    String(listing.organisation_id),
    caller.id,
  );
  if (member?.role === 'manager') return 'manage';
  if (member?.role === 'viewer') return 'read';
  return undefined;
}

/** Whether the caller may see the listing: anyone a published one, whoever has access to it any. */
export const visibleTo = async (db: Database, listing: Row, caller?: Caller) =>
  listing.status === 'published' || (await accessTo(db, listing, caller)) !== undefined;

/** The listing, when the caller may see it; a 404 otherwise. */
export async function visibleListing(db: Database, id: string, caller?: Caller): Promise<Row> {
  const listing = await findListing(db, id);
  if (!listing || !(await visibleTo(db, listing, caller))) throw notFound();
  return listing;
}

/** The listing, when the caller manages it: a 404 when they cannot see it, a 403 when they can but do not. */
export async function ownListing(db: Database, id: string, caller: Caller): Promise<Row> {
  const listing = await visibleListing(db, id, caller);
  if ((await accessTo(db, listing, caller)) !== 'manage') throw forbidden('not-the-host');
  return listing;
}

export function changeable(listing: Row) {
  if (listing.status === 'archived') throw notAllowed('listing-archived');
}

function description(body: Body) {
  const title = string(body, 'title');
  const city = string(body, 'city');
  const capacity = integer(body, 'capacity');
  const nightlyPrice = integer(body, 'nightlyPrice');
  const cleaningFee = integer(body, 'cleaningFee');
  const cancellationPolicy = string(body, 'cancellationPolicy');
  const length = [...title].length;
  if (length < 1 || length > 100 || title.trim() === '') throw notAllowed('invalid-title');
  if (city.trim() === '') throw notAllowed('invalid-city');
  if (capacity < 1 || capacity > 16) throw notAllowed('invalid-capacity');
  if (nightlyPrice < 100) throw notAllowed('invalid-nightly-price');
  if (cleaningFee < 0) throw notAllowed('invalid-cleaning-fee');
  if (!POLICIES.includes(cancellationPolicy)) throw notAllowed('invalid-cancellation-policy');
  return { title, city, capacity, nightlyPrice, cleaningFee, cancellationPolicy };
}

export function range(body: Body) {
  const from = string(body, 'from');
  const to = string(body, 'to');
  if (!isDate(from) || !isDate(to)) throw notAllowed('invalid-date');
  const count = daysBetween(from, to);
  if (count < 1 || count > MAX_RANGE) throw notAllowed('invalid-range');
  return { from, to };
}

/** Parses a search's or a calendar's query; a query that makes no sense is a 400. */
function query(request: FastifyRequest) {
  return request.query as Record<string, string | undefined>;
}

/** The range of nights a read asks for (`from` to the night before `to`); a range that makes no sense is a 400. */
export function readRange(request: FastifyRequest) {
  const { from, to } = query(request);
  if (!isDate(from) || !isDate(to) || to <= from || daysBetween(from, to) > 10 * MAX_RANGE)
    throw new Refused(400, 'invalid-range');
  return { from, to };
}

const COORDINATE = /^-?\d+(\.\d+)?$/;

/**
 * The area of a search on a map (request 14): a box given by its four sides, all of them or none.
 * A box upside down, or a coordinate out of range, makes no sense.
 */
function areaOf(rest: Record<string, string | undefined>) {
  const sides = [rest.south, rest.west, rest.north, rest.east];
  if (sides.every(side => side === undefined)) return undefined;
  if (sides.some(side => side === undefined || !COORDINATE.test(side))) throw new Refused(400, 'invalid-area');
  const [south, west, north, east] = sides.map(Number);
  if ([south, north].some(latitude => latitude < -90 || latitude > 90)) throw new Refused(400, 'invalid-area');
  if ([west, east].some(longitude => longitude < -180 || longitude > 180)) throw new Refused(400, 'invalid-area');
  if (south > north || west > east) throw new Refused(400, 'invalid-area');
  return { south, west, north, east };
}

/** Sets a season on the nights in [from, to): a later season replaces an earlier one on the nights they share. */
export async function setSeason(db: Database, listingId: string, from: string, to: string, nightlyPrice: number) {
  for (const night of nights(from, to))
    await run(
      db,
      `INSERT INTO seasonal_prices (listing_id, night, nightly_price) VALUES (?, ?, ?)
       ON CONFLICT (listing_id, night) DO UPDATE SET nightly_price = excluded.nightly_price`,
      listingId,
      night,
      nightlyPrice,
    );
}

/** Refuses to block nights in [from, to) that a booking or a hold has taken (requests 6, 7 and 20). */
export async function ensureBlockable(db: Database, listingId: string, from: string, to: string, now = Date.now()) {
  const booked = await one(
    db,
    `SELECT id FROM bookings WHERE listing_id = ? AND check_in < ? AND check_out > ? AND ${HOLDS}`,
    listingId,
    to,
    from,
    now,
  );
  if (booked) throw notAllowed('nights-booked');
  const held = await one(
    db,
    `SELECT id FROM holds WHERE listing_id = ? AND check_in < ? AND check_out > ? AND ${RUNNING}`,
    listingId,
    to,
    from,
    now,
  );
  if (held) throw notAllowed('nights-held');
}

/** Blocks the nights in [from, to). */
export async function block(db: Database, listingId: string, from: string, to: string) {
  for (const night of nights(from, to))
    await run(
      db,
      'INSERT INTO blocked_nights (listing_id, night) VALUES (?, ?) ON CONFLICT DO NOTHING',
      listingId,
      night,
    );
}

export function listingRoutes(app: FastifyInstance, db: Database) {
  /** Runs a host's change to one of their listings in a transaction. */
  const change = async (request: FastifyRequest, work: (listing: Row, caller: Caller) => Promise<void>) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    await transaction(db, async () => work(await ownListing(db, id, caller), caller));
  };

  app.post('/listings', async (request, reply) => {
    const caller = await signedIn(db, request);
    if (!caller.roles.includes('host')) throw forbidden('not-a-host');
    const fields = description(bodyOf(request));
    const id = randomUUID();
    await transaction(
      db,
      async () =>
        await run(
          db,
          `INSERT INTO listings (id, host_id, title, city, city_key, capacity, nightly_price, cleaning_fee,
           cancellation_policy, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
          id,
          caller.id,
          fields.title,
          fields.city,
          fields.city.trim().toLowerCase(),
          fields.capacity,
          fields.nightlyPrice,
          fields.cleaningFee,
          fields.cancellationPolicy,
          Date.now(),
        ),
    );
    return reply.code(201).send({ id });
  });

  app.put('/listings/:id', async (request, reply) => {
    const fields = description(bodyOf(request));
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        `UPDATE listings SET title = ?, city = ?, city_key = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?,
           cancellation_policy = ? WHERE id = ?`,
        fields.title,
        fields.city,
        fields.city.trim().toLowerCase(),
        fields.capacity,
        fields.nightlyPrice,
        fields.cleaningFee,
        fields.cancellationPolicy,
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/publish', async (request, reply) => {
    await change(request, async listing => {
      if (listing.status !== 'draft' && listing.status !== 'suspended') throw notAllowed('cannot-publish');
      await run(
        db,
        `UPDATE listings SET status = 'published', first_published_at = COALESCE(first_published_at, ?) WHERE id = ?`,
        Date.now(),
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/suspend', async (request, reply) => {
    await change(request, async listing => {
      if (listing.status !== 'published') throw notAllowed('cannot-suspend');
      await run(db, `UPDATE listings SET status = 'suspended' WHERE id = ?`, String(listing.id));
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/archive', async (request, reply) => {
    await change(request, async listing => {
      changeable(listing);
      await run(db, `UPDATE listings SET status = 'archived' WHERE id = ?`, String(listing.id));
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/block', async (request, reply) => {
    const { from, to } = range(bodyOf(request));
    await change(request, async listing => {
      changeable(listing);
      await ensureBlockable(db, String(listing.id), from, to);
      await block(db, String(listing.id), from, to);
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/unblock', async (request, reply) => {
    const { from, to } = range(bodyOf(request));
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'DELETE FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?',
        String(listing.id),
        from,
        to,
      );
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/stay-limits', async (request, reply) => {
    const body = bodyOf(request);
    const minNights = integer(body, 'minNights');
    const maxNights = integer(body, 'maxNights');
    if (minNights < 1 || maxNights > MAX_RANGE || minNights > maxNights) throw notAllowed('invalid-stay-limits');
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'UPDATE listings SET min_nights = ?, max_nights = ? WHERE id = ?',
        minNights,
        maxNights,
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/tourist-tax', async (request, reply) => {
    const perGuestPerNight = integer(bodyOf(request), 'perGuestPerNight');
    if (perGuestPerNight < 0) throw notAllowed('invalid-tourist-tax');
    await change(request, async listing => {
      changeable(listing);
      await run(db, 'UPDATE listings SET tourist_tax = ? WHERE id = ?', perGuestPerNight, String(listing.id));
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/booking-mode', async (request, reply) => {
    const mode = string(bodyOf(request), 'mode');
    if (!MODES.includes(mode)) throw notAllowed('invalid-booking-mode');
    await change(request, async listing => {
      changeable(listing);
      await run(db, 'UPDATE listings SET booking_mode = ? WHERE id = ?', mode, String(listing.id));
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/amenities', async (request, reply) => {
    const amenities = strings(bodyOf(request), 'amenities');
    if (amenities.some(name => !AMENITIES.includes(name))) throw notAllowed('unknown-amenity');
    if (new Set(amenities).size !== amenities.length) throw notAllowed('amenity-named-twice');
    await change(request, async listing => {
      changeable(listing);
      await run(db, 'UPDATE listings SET amenities = ? WHERE id = ?', amenityBits(amenities), String(listing.id));
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/house-rules', async (request, reply) => {
    const body = bodyOf(request);
    const pets = boolean(body, 'pets');
    const smoking = boolean(body, 'smoking');
    const events = boolean(body, 'events');
    const checkInFrom = string(body, 'checkInFrom');
    const checkOutBefore = string(body, 'checkOutBefore');
    if (!TIME.test(checkInFrom) || !TIME.test(checkOutBefore)) throw notAllowed('invalid-time');
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'UPDATE listings SET pets = ?, smoking = ?, events = ?, check_in_from = ?, check_out_before = ? WHERE id = ?',
        Number(pets),
        Number(smoking),
        Number(events),
        checkInFrom,
        checkOutBefore,
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/location', async (request, reply) => {
    const body = bodyOf(request);
    const latitude = decimal(body, 'latitude');
    const longitude = decimal(body, 'longitude');
    if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) throw notAllowed('invalid-location');
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'UPDATE listings SET latitude = ?, longitude = ? WHERE id = ?',
        latitude,
        longitude,
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/favourite', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    await transaction(db, async () => {
      // Only a published listing is saved: a draft, or one that does not exist, cannot be.
      const listing = await findListing(db, id);
      if (!listing || !(await visibleTo(db, listing, caller))) throw notFound();
      if (listing.status !== 'published') throw notAllowed('listing-not-published');
      await run(
        db,
        'INSERT INTO favourites (account_id, listing_id, saved_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
        caller.id,
        id,
        Date.now(),
      );
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/unfavourite', async (request, reply) => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    await transaction(db, async () =>
      run(db, 'DELETE FROM favourites WHERE account_id = ? AND listing_id = ?', caller.id, id),
    );
    return reply.code(204).send();
  });

  app.get('/favourites', async request => {
    const caller = await signedIn(db, request);
    return (
      await all(
        db,
        `SELECT l.id, l.title, l.city, l.nightly_price, l.status FROM favourites f JOIN listings l ON l.id = f.listing_id
       WHERE f.account_id = ? ORDER BY f.saved_at DESC, f.seq DESC`,
        caller.id,
      )
    ).map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: row.nightly_price,
      status: row.status,
    }));
  });

  app.post('/listings/:id/seasonal-prices', async (request, reply) => {
    const body = bodyOf(request);
    const { from, to } = range(body);
    const nightlyPrice = integer(body, 'nightlyPrice');
    if (nightlyPrice < 100) throw notAllowed('invalid-nightly-price');
    await change(request, async listing => {
      changeable(listing);
      await setSeason(db, String(listing.id), from, to, nightlyPrice);
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/seasonal-prices/clear', async (request, reply) => {
    const { from, to } = range(bodyOf(request));
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'DELETE FROM seasonal_prices WHERE listing_id = ? AND night >= ? AND night < ?',
        String(listing.id),
        from,
        to,
      );
    });
    return reply.code(204).send();
  });

  app.get('/listings/:id/prices', async request => {
    const { id } = request.params as { id: string };
    const listing = await visibleListing(db, id, await maybeSignedIn(db, request));
    const { from, to } = readRange(request);
    return await nightPrices(db, listing, from, to);
  });

  app.put('/listings/:id/discounts', async (request, reply) => {
    const body = bodyOf(request);
    const weeklyPercent = integer(body, 'weeklyPercent');
    const monthlyPercent = integer(body, 'monthlyPercent');
    if ([weeklyPercent, monthlyPercent].some(percent => percent < 0 || percent > 50))
      throw notAllowed('invalid-discount');
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'UPDATE listings SET weekly_percent = ?, monthly_percent = ? WHERE id = ?',
        weeklyPercent,
        monthlyPercent,
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/booking-window', async (request, reply) => {
    const body = bodyOf(request);
    const minNoticeDays = integer(body, 'minNoticeDays');
    const maxAdvanceDays = integer(body, 'maxAdvanceDays');
    if (minNoticeDays < 0 || minNoticeDays > 30 || maxAdvanceDays < 1 || maxAdvanceDays > 730)
      throw notAllowed('invalid-booking-window');
    if (minNoticeDays > maxAdvanceDays) throw notAllowed('notice-longer-than-advance');
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'UPDATE listings SET min_notice_days = ?, max_advance_days = ? WHERE id = ?',
        minNoticeDays,
        maxAdvanceDays,
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/arrival-days', async (request, reply) => {
    const body = bodyOf(request);
    const checkInDays = strings(body, 'checkInDays');
    const checkOutDays = strings(body, 'checkOutDays');
    for (const days of [checkInDays, checkOutDays]) {
      if (days.length === 0) throw notAllowed('no-day');
      if (days.some(name => !WEEKDAYS.includes(name))) throw notAllowed('unknown-day');
    }
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'UPDATE listings SET check_in_days = ?, check_out_days = ? WHERE id = ?',
        dayBits(checkInDays),
        dayBits(checkOutDays),
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  /** The guests the price includes, and the fee per guest above them and per night (request 41). */
  app.put('/listings/:id/extra-guests', async (request, reply) => {
    const body = bodyOf(request);
    const fromGuests = integer(body, 'fromGuests');
    const perGuestPerNight = integer(body, 'perGuestPerNight');
    if (fromGuests < 1 || fromGuests > 20 || perGuestPerNight < 0) throw notAllowed('invalid-extra-guests');
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'UPDATE listings SET extra_from_guests = ?, extra_per_guest = ? WHERE id = ?',
        fromGuests,
        perGuestPerNight,
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  /** A discount for stays whose check-in is at most `withinDays` days from today (request 42). */
  app.put('/listings/:id/last-minute', async (request, reply) => {
    const body = bodyOf(request);
    const withinDays = integer(body, 'withinDays');
    const percent = integer(body, 'percent');
    if (withinDays < 1 || withinDays > 30 || percent < 0 || percent > 50) throw notAllowed('invalid-last-minute');
    await change(request, async listing => {
      changeable(listing);
      await run(
        db,
        'UPDATE listings SET last_minute_days = ?, last_minute_percent = ? WHERE id = ?',
        withinDays,
        percent,
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  /** A promotion code (request 43): letters and digits, kept in capitals, unique on the listing. */
  app.post('/listings/:id/codes', async (request, reply) => {
    const body = bodyOf(request);
    const code = string(body, 'code');
    const percent = integer(body, 'percent');
    const uses = integer(body, 'uses');
    const id = randomUUID();
    await change(request, async listing => {
      changeable(listing);
      if (!/^[A-Za-z0-9]{4,20}$/.test(code)) throw notAllowed('invalid-code');
      if (percent < 1 || percent > 50) throw notAllowed('invalid-percent');
      if (uses < 1) throw notAllowed('invalid-uses');
      const upper = code.toUpperCase();
      if (await one(db, 'SELECT id FROM promotion_codes WHERE listing_id = ? AND code = ?', String(listing.id), upper))
        throw notAllowed('code-taken');
      await run(
        db,
        `INSERT INTO promotion_codes (id, listing_id, code, percent, uses, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
        id,
        String(listing.id),
        upper,
        percent,
        uses,
        Date.now(),
      );
    });
    return reply.code(201).send({ id });
  });

  app.get('/listings/:id/codes', async request => {
    const caller = await signedIn(db, request);
    const { id } = request.params as { id: string };
    await ownListing(db, id, caller);
    return (await all(db, 'SELECT * FROM promotion_codes WHERE listing_id = ? ORDER BY created_at, seq', id)).map(
      row => ({
        id: row.id,
        code: row.code,
        percent: row.percent,
        uses: row.uses,
        usesLeft: Number(row.uses) - Number(row.used),
      }),
    );
  });

  /**
   * The prices of many nights at once (request 45), each a season of one night, all or nothing: a date
   * given twice, in the past, or a price below 100 cents refuses them all.
   */
  app.put('/listings/:id/prices', async (request, reply) => {
    const body = bodyOf(request);
    const given = body.prices;
    if (!Array.isArray(given)) throw badShape('prices');
    const prices = given.map(each => {
      if (typeof each !== 'object' || each === null || Array.isArray(each)) throw badShape('prices');
      return { date: string(each as Body, 'date'), nightlyPrice: integer(each as Body, 'nightlyPrice') };
    });
    if (prices.length < 1 || prices.length > MAX_RANGE + 1) throw notAllowed('invalid-number-of-prices');
    const now = today();
    if (prices.some(each => !isDate(each.date))) throw notAllowed('invalid-date');
    if (new Set(prices.map(each => each.date)).size !== prices.length) throw notAllowed('date-given-twice');
    if (prices.some(each => each.date < now)) throw notAllowed('date-in-the-past');
    if (prices.some(each => each.nightlyPrice < 100)) throw notAllowed('invalid-nightly-price');
    await change(request, async listing => {
      changeable(listing);
      for (const each of prices)
        await setSeason(db, String(listing.id), each.date, addDays(each.date, 1), each.nightlyPrice);
    });
    return reply.code(204).send();
  });

  app.get('/listings/mine', async request => {
    const caller = await signedIn(db, request);
    return (
      await all(
        db,
        `SELECT * FROM listings WHERE host_id = ? OR organisation_id IN
         (SELECT organisation_id FROM organisation_members WHERE account_id = ?)
       ORDER BY created_at DESC, seq DESC`,
        caller.id,
        caller.id,
      )
    ).map(present);
  });

  app.get('/listings/:id', async request => {
    const { id } = request.params as { id: string };
    return present(await visibleListing(db, id, await maybeSignedIn(db, request)));
  });

  app.get('/listings/:id/calendar', async request => {
    const { id } = request.params as { id: string };
    const listing = await visibleListing(db, id, await maybeSignedIn(db, request));
    const { from, to } = readRange(request);
    // A held night reads as taken whoever asks, its traveller too (request 20).
    const taken = await takenNights(db, String(listing.id), from, to);
    return nights(from, to).map(date => ({ date, available: !taken.has(date) }));
  });

  app.get('/listings', async request => {
    const { city, checkIn, checkOut, guests, maxPrice, amenities, pets, ...rest } = query(request);
    const area = areaOf(rest);
    const named = typeof city === 'string' && city.trim() !== '';
    if (!named && !area) throw new Refused(400, 'city-or-area-required');
    let count = 1;
    if (guests !== undefined) {
      if (!/^-?\d+$/.test(guests) || Number(guests) < 1) throw new Refused(400, 'invalid-guests');
      count = Number(guests);
    }
    const dated = checkIn !== undefined || checkOut !== undefined;
    if (dated && (!isDate(checkIn) || !isDate(checkOut) || checkOut <= checkIn)) throw new Refused(400, 'invalid-stay');
    if (maxPrice !== undefined && !/^\d+$/.test(maxPrice)) throw new Refused(400, 'invalid-max-price');
    const wanted = amenities === undefined || amenities === '' ? [] : amenities.split(',').map(name => name.trim());
    if (wanted.some(name => !AMENITIES.includes(name))) throw new Refused(400, 'unknown-amenity');
    if (pets !== undefined && pets !== 'true' && pets !== 'false') throw new Refused(400, 'invalid-pets');

    const where = [`l.status = 'published'`, 'l.capacity >= ?'];
    const params: (string | number)[] = [count];
    if (named) {
      where.push('l.city_key = ?');
      params.push(city.trim().toLowerCase());
    }
    if (area) {
      where.push('l.latitude IS NOT NULL AND l.latitude BETWEEN ? AND ? AND l.longitude BETWEEN ? AND ?');
      params.push(area.south, area.north, area.west, area.east);
    }
    if (maxPrice !== undefined) {
      where.push('l.nightly_price <= ?');
      params.push(Number(maxPrice));
    }
    if (wanted.length > 0) {
      where.push('(l.amenities & ?) = ?');
      params.push(amenityBits(wanted), amenityBits(wanted));
    }
    if (pets === 'true') where.push('l.pets = 1');
    if (dated) {
      const length = daysBetween(checkIn!, checkOut!);
      const notice = daysBetween(today(), checkIn!);
      where.push(
        `l.min_notice_days <= ? AND l.max_advance_days >= ?`,
        '(l.check_in_days & ?) != 0',
        '(l.check_out_days & ?) != 0',
      );
      params.push(notice, notice, 1 << weekday(checkIn!), 1 << weekday(checkOut!));
      where.push(`l.min_nights <= ? AND l.max_nights >= ?
        AND NOT EXISTS (SELECT 1 FROM blocked_nights b WHERE b.listing_id = l.id AND b.night >= ? AND b.night < ?)
        AND NOT EXISTS (SELECT 1 FROM bookings k WHERE k.listing_id = l.id AND k.check_in < ? AND k.check_out > ?
          AND (k.status = 'confirmed' OR (k.status = 'requested' AND k.expires_at > ?)))
        AND NOT EXISTS (SELECT 1 FROM holds h WHERE h.listing_id = l.id AND h.check_in < ? AND h.check_out > ?
          AND h.ended_at IS NULL AND h.expires_at > ?)`);
      const now = Date.now();
      params.push(length, length, checkIn!, checkOut!, checkOut!, checkIn!, now, checkOut!, checkIn!, now);
    }
    return (
      await all(
        db,
        `SELECT l.* FROM listings l WHERE ${where.join(' AND ')}
       ORDER BY l.nightly_price ASC, l.first_published_at ASC, l.id ASC`,
        ...params,
      )
    ).map(present);
  });
}
