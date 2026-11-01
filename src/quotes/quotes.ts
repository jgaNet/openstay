import { v4 as uuid } from 'uuid';
import { findAccount } from '../accounts/accounts';
import { Database } from '../database';
import { isDate, nightsBetween } from '../dates';
import { badRequest, conflict, forbidden, notFound, unprocessable } from '../http';
import { TAKEN_NIGHTS } from '../listings/calendar';
import { CancellationPolicy, Listing, ListingRow, LISTING_COLUMNS, toListing } from '../listings/listings';

/** Whom a line of a quote is paid to. */
export type Payee = 'host' | 'external' | 'platform';

export interface QuoteLine {
  label: string;
  for: Payee;
  amount: number;
}

export interface QuoteRequest {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}

export interface Quote extends QuoteRequest {
  id: string;
  nights: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: CancellationPolicy;
  validUntil: string;
}

/** The day it is now, `YYYY-MM-DD`, in UTC. */
const today = (now: Date) => now.toISOString().slice(0, 10);

/** The lines of a stay at the listing as it is now; the platform takes nothing. */
export function linesFor(listing: Listing, nights: number, guests: number): QuoteLine[] {
  return [
    { label: 'nights', for: 'host', amount: nights * listing.nightlyPrice },
    { label: 'cleaning fee', for: 'host', amount: listing.cleaningFee },
    { label: 'tourist tax', for: 'external', amount: guests * nights * listing.touristTax },
    { label: 'platform fee', for: 'platform', amount: 0 },
  ];
}

/**
 * Prices the stay for the traveller and keeps the quote as given, so later changes to the listing do
 * not reach it. Answers the quote's id.
 */
export function createQuote(
  db: Database,
  travellerId: string,
  request: QuoteRequest,
  { ttlSeconds, now = new Date() }: { ttlSeconds: number; now?: Date },
): string {
  const { listingId, checkIn, checkOut, guests } = request;
  if (!isDate(checkIn)) throw badRequest('checkIn must be a date, YYYY-MM-DD');
  if (!isDate(checkOut)) throw badRequest('checkOut must be a date, YYYY-MM-DD');
  if (!Number.isInteger(guests) || guests < 1) throw unprocessable('guests must be a whole number, at least 1');
  if (!findAccount(db, travellerId).roles.includes('traveller')) throw forbidden('only a traveller asks for a quote');

  const row = db.prepare(`SELECT ${LISTING_COLUMNS} FROM listings WHERE id = ?`).get(listingId) as
    ListingRow | undefined;
  const listing = row && toListing(row);
  if (!listing) throw notFound('no such listing');
  if (listing.hostId === travellerId) throw forbidden('a host does not ask for a quote of their own listing');
  if (listing.status !== 'published') throw notFound('no such listing');

  if (guests > listing.capacity) throw unprocessable(`the listing takes at most ${listing.capacity} guests`);
  if (checkIn < today(now)) throw unprocessable('checkIn must not be before today');
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) throw unprocessable('checkOut must be after checkIn');
  if (nights < listing.minNights || nights > listing.maxNights) {
    throw unprocessable(`the listing takes stays of ${listing.minNights} to ${listing.maxNights} nights`);
  }
  for (const query of TAKEN_NIGHTS) {
    const taken = db.prepare(query).get({ listing: listingId, from: checkIn, to: checkOut }) as
      { night: string } | undefined;
    if (taken) throw conflict(`the night of ${taken.night} cannot be booked`);
  }

  const lines = linesFor(listing, nights, guests);
  const total = lines.reduce((sum, line) => sum + line.amount, 0);
  if (!Number.isSafeInteger(total)) throw unprocessable('the stay costs too much to be quoted');
  const id = uuid();
  const validUntil = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
  db.prepare(
    `INSERT INTO quotes (id, traveller_id, listing_id, check_in, check_out, guests, nights, lines, total,
       cancellation_policy, valid_until, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    travellerId,
    listingId,
    checkIn,
    checkOut,
    guests,
    nights,
    JSON.stringify(lines),
    total,
    listing.cancellationPolicy,
    validUntil,
    now.toISOString(),
  );
  return id;
}

interface QuoteRow {
  id: string;
  traveller_id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  nights: number;
  lines: string;
  total: number;
  cancellation_policy: CancellationPolicy;
  valid_until: string;
}

/** The quote, for the traveller who asked for it; to anyone else it does not exist (404). */
export function findQuote(db: Database, id: string, accountId: string): Quote {
  const row = db.prepare('SELECT * FROM quotes WHERE id = ?').get(id) as QuoteRow | undefined;
  if (!row || row.traveller_id !== accountId) throw notFound();
  return {
    id: row.id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    nights: row.nights,
    lines: JSON.parse(row.lines) as QuoteLine[],
    total: row.total,
    cancellationPolicy: row.cancellation_policy,
    validUntil: row.valid_until,
  };
}
