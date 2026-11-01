import { randomUUID } from 'node:crypto';
import { FastifyInstance, FastifyRequest } from 'fastify';
import { daysBetween, isDate, nights } from './dates';
import { all, Database, one, Row, run, transaction } from './db';
import {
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
  };
}

/** The nights in [from, to) that cannot be booked: blocked by the host, or held by a booking. */
export function takenNights(db: Database, listingId: string, from: string, to: string, now = Date.now()): Set<string> {
  const taken = new Set<string>();
  for (const row of all(
    db,
    'SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?',
    listingId,
    from,
    to,
  ))
    taken.add(String(row.night));
  for (const row of all(
    db,
    `SELECT check_in, check_out FROM bookings WHERE listing_id = ? AND check_in < ? AND check_out > ? AND ${HOLDS}`,
    listingId,
    to,
    from,
    now,
  ))
    for (const night of nights(String(row.check_in), String(row.check_out)))
      if (night >= from && night < to) taken.add(night);
  return taken;
}

export const findListing = (db: Database, id: string) => one(db, 'SELECT * FROM listings WHERE id = ?', id);

const visibleTo = (listing: Row, caller?: Caller) => listing.status === 'published' || listing.host_id === caller?.id;

/** The listing, when the caller may see it; a 404 otherwise. */
function visibleListing(db: Database, id: string, caller?: Caller): Row {
  const listing = findListing(db, id);
  if (!listing || !visibleTo(listing, caller)) throw notFound();
  return listing;
}

/** The listing, when the caller is its host: a 404 when they cannot see it, a 403 when they can but are not. */
function ownListing(db: Database, id: string, caller: Caller): Row {
  const listing = visibleListing(db, id, caller);
  if (listing.host_id !== caller.id) throw forbidden('not-the-host');
  return listing;
}

function changeable(listing: Row) {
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

function range(body: Body) {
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

export function listingRoutes(app: FastifyInstance, db: Database) {
  /** Runs a host's change to one of their listings in a transaction. */
  const change = (request: FastifyRequest, work: (listing: Row, caller: Caller) => void) => {
    const caller = signedIn(db, request);
    const { id } = request.params as { id: string };
    transaction(db, () => work(ownListing(db, id, caller), caller));
  };

  app.post('/listings', async (request, reply) => {
    const caller = signedIn(db, request);
    if (!caller.roles.includes('host')) throw forbidden('not-a-host');
    const fields = description(bodyOf(request));
    const id = randomUUID();
    transaction(db, () =>
      run(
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
    change(request, listing => {
      changeable(listing);
      run(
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
    change(request, listing => {
      if (listing.status !== 'draft' && listing.status !== 'suspended') throw notAllowed('cannot-publish');
      run(
        db,
        `UPDATE listings SET status = 'published', first_published_at = COALESCE(first_published_at, ?) WHERE id = ?`,
        Date.now(),
        String(listing.id),
      );
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/suspend', async (request, reply) => {
    change(request, listing => {
      if (listing.status !== 'published') throw notAllowed('cannot-suspend');
      run(db, `UPDATE listings SET status = 'suspended' WHERE id = ?`, String(listing.id));
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/archive', async (request, reply) => {
    change(request, listing => {
      changeable(listing);
      run(db, `UPDATE listings SET status = 'archived' WHERE id = ?`, String(listing.id));
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/block', async (request, reply) => {
    const { from, to } = range(bodyOf(request));
    change(request, listing => {
      changeable(listing);
      const id = String(listing.id);
      const held = all(
        db,
        `SELECT id FROM bookings WHERE listing_id = ? AND check_in < ? AND check_out > ? AND ${HOLDS}`,
        id,
        to,
        from,
        Date.now(),
      );
      if (held.length > 0) throw notAllowed('nights-booked');
      const insert = db.prepare('INSERT OR IGNORE INTO blocked_nights (listing_id, night) VALUES (?, ?)');
      for (const night of nights(from, to)) insert.run(id, night);
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/unblock', async (request, reply) => {
    const { from, to } = range(bodyOf(request));
    change(request, listing => {
      changeable(listing);
      run(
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
    change(request, listing => {
      changeable(listing);
      run(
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
    change(request, listing => {
      changeable(listing);
      run(db, 'UPDATE listings SET tourist_tax = ? WHERE id = ?', perGuestPerNight, String(listing.id));
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/booking-mode', async (request, reply) => {
    const mode = string(bodyOf(request), 'mode');
    if (!MODES.includes(mode)) throw notAllowed('invalid-booking-mode');
    change(request, listing => {
      changeable(listing);
      run(db, 'UPDATE listings SET booking_mode = ? WHERE id = ?', mode, String(listing.id));
    });
    return reply.code(204).send();
  });

  app.put('/listings/:id/amenities', async (request, reply) => {
    const amenities = strings(bodyOf(request), 'amenities');
    if (amenities.some(name => !AMENITIES.includes(name))) throw notAllowed('unknown-amenity');
    if (new Set(amenities).size !== amenities.length) throw notAllowed('amenity-named-twice');
    change(request, listing => {
      changeable(listing);
      run(db, 'UPDATE listings SET amenities = ? WHERE id = ?', amenityBits(amenities), String(listing.id));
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
    change(request, listing => {
      changeable(listing);
      run(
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
    change(request, listing => {
      changeable(listing);
      run(db, 'UPDATE listings SET latitude = ?, longitude = ? WHERE id = ?', latitude, longitude, String(listing.id));
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/favourite', async (request, reply) => {
    const caller = signedIn(db, request);
    const { id } = request.params as { id: string };
    transaction(db, () => {
      // Only a published listing is saved: a draft, or one that does not exist, cannot be.
      const listing = findListing(db, id);
      if (!listing || !visibleTo(listing, caller)) throw notFound();
      if (listing.status !== 'published') throw notAllowed('listing-not-published');
      run(
        db,
        'INSERT OR IGNORE INTO favourites (account_id, listing_id, saved_at) VALUES (?, ?, ?)',
        caller.id,
        id,
        Date.now(),
      );
    });
    return reply.code(204).send();
  });

  app.post('/listings/:id/unfavourite', async (request, reply) => {
    const caller = signedIn(db, request);
    const { id } = request.params as { id: string };
    transaction(db, () => run(db, 'DELETE FROM favourites WHERE account_id = ? AND listing_id = ?', caller.id, id));
    return reply.code(204).send();
  });

  app.get('/favourites', async request => {
    const caller = signedIn(db, request);
    return all(
      db,
      `SELECT l.id, l.title, l.city, l.nightly_price, l.status FROM favourites f JOIN listings l ON l.id = f.listing_id
       WHERE f.account_id = ? ORDER BY f.saved_at DESC, f.rowid DESC`,
      caller.id,
    ).map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: row.nightly_price,
      status: row.status,
    }));
  });

  app.get('/listings/mine', async request => {
    const caller = signedIn(db, request);
    return all(db, 'SELECT * FROM listings WHERE host_id = ? ORDER BY created_at DESC, rowid DESC', caller.id).map(
      present,
    );
  });

  app.get('/listings/:id', async request => {
    const { id } = request.params as { id: string };
    return present(visibleListing(db, id, maybeSignedIn(db, request)));
  });

  app.get('/listings/:id/calendar', async request => {
    const { id } = request.params as { id: string };
    const listing = visibleListing(db, id, maybeSignedIn(db, request));
    const { from, to } = query(request);
    if (!isDate(from) || !isDate(to) || to <= from || daysBetween(from, to) > 10 * MAX_RANGE)
      throw new Refused(400, 'invalid-range');
    const taken = takenNights(db, String(listing.id), from, to);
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
      where.push(`l.min_nights <= ? AND l.max_nights >= ?
        AND NOT EXISTS (SELECT 1 FROM blocked_nights b WHERE b.listing_id = l.id AND b.night >= ? AND b.night < ?)
        AND NOT EXISTS (SELECT 1 FROM bookings k WHERE k.listing_id = l.id AND k.check_in < ? AND k.check_out > ?
          AND (k.status = 'confirmed' OR (k.status = 'requested' AND k.expires_at > ?)))`);
      params.push(length, length, checkIn!, checkOut!, checkOut!, checkIn!, Date.now());
    }
    return all(
      db,
      `SELECT l.* FROM listings l WHERE ${where.join(' AND ')}
       ORDER BY l.nightly_price ASC, l.first_published_at ASC, l.id ASC`,
      ...params,
    ).map(present);
  });
}
