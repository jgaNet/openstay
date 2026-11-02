import { daysBetween, today } from './dates';
import { Database, one, Row } from './db';
import { Caller, notAllowed, notFound } from './http';
import { allowsDay, findListing, nightPrices, takenNights, visibleTo } from './listings';

export interface Line {
  label: string;
  for: 'host' | 'external' | 'platform';
  amount: number;
}

export interface Stay {
  listingId: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}

/**
 * Decides whether `caller` may have `stay` at `now`, as a quote decides (requests 5, 17 and 18), and
 * prices it at the listing's terms of now: refused with what the rule names, or the listing and the
 * lines. Every request that gives a stay asks this: a quote, a hold, a change of dates. `exceptBooking`
 * is a booking whose nights count as the stay's own (a change of its dates).
 */
export async function assessStay(
  db: Database,
  caller: Caller,
  { listingId, checkIn, checkOut, guests }: Stay,
  {
    now = Date.now(),
    exceptBooking,
    code,
  }: {
    now?: number;
    exceptBooking?: string;
    /** A promotion code given with a quote (request 43). */
    code?: string;
  } = {},
): Promise<{
  listing: Row;
  nights: number;
  lines: Line[];
  total: number;
  nightlyPrices: { date: string; price: number }[];
  code: string | null;
  codeId: string | null;
}> {
  if (checkOut <= checkIn) throw notAllowed('no-night');
  if (guests < 1) throw notAllowed('invalid-guests');
  if (checkIn < today(now)) throw notAllowed('check-in-in-the-past');
  const listing = await findListing(db, listingId);
  if (!listing || !(await visibleTo(db, listing, caller))) throw notFound();
  if (listing.host_id === caller.id) throw notAllowed('own-listing');
  if (listing.status !== 'published') throw notAllowed('listing-not-published');
  if (guests > Number(listing.capacity)) throw notAllowed('too-many-guests');
  const nights = daysBetween(checkIn, checkOut);
  if (nights < Number(listing.min_nights) || nights > Number(listing.max_nights)) throw notAllowed('stay-length');
  const notice = daysBetween(today(now), checkIn);
  if (notice < Number(listing.min_notice_days)) throw notAllowed('too-little-notice');
  if (notice > Number(listing.max_advance_days)) throw notAllowed('too-far-ahead');
  if (!allowsDay(listing, 'check_in_days', checkIn)) throw notAllowed('check-in-day-not-allowed');
  if (!allowsDay(listing, 'check_out_days', checkOut)) throw notAllowed('check-out-day-not-allowed');
  if ((await takenNights(db, listingId, checkIn, checkOut, now, { viewer: caller.id, exceptBooking })).size > 0)
    throw notAllowed('nights-taken');
  let promotion: Row | undefined;
  if (code !== undefined) {
    promotion = await one(
      db,
      'SELECT * FROM promotion_codes WHERE listing_id = ? AND code = ?',
      listingId,
      code.toUpperCase(),
    );
    if (!promotion) throw notAllowed('unknown-code');
    if (Number(promotion.used) >= Number(promotion.uses)) throw notAllowed('code-used-up');
  }
  const prices = await nightPrices(db, listing, checkIn, checkOut);
  const priced = priceStay(listing, prices, guests, {
    notice,
    code: promotion && { code: String(promotion.code), percent: Number(promotion.percent) },
  });
  return {
    listing,
    nights,
    lines: priced.lines,
    total: priced.lines.reduce((total, line) => total + line.amount, 0),
    // Each night as the quote priced it, before any discount (request 44).
    nightlyPrices: prices.map(night => ({ date: night.date, price: night.nightlyPrice })),
    code: priced.code,
    codeId: priced.code ? String(promotion!.id) : null,
  };
}

/** A discount a stay could have: its line's name, and its percentage of the nights. */
interface Discount {
  label: string;
  percent: number;
  /** A promotion code's (request 43): it applies only when larger than every other. */
  code?: string;
}

/**
 * A stay's lines: the nights at each one's price; one discount, the largest of those the stay could
 * have (weekly or monthly, request 16; last-minute, request 42; a code, request 43), on the nights only
 * and rounded down to the cent; the cleaning fee; the fee for guests above those the price includes
 * (request 41), untouched by discounts; the tourist tax; the platform's share, nothing. Gives too the
 * code whose discount it applied, if any.
 */
export function priceStay(
  listing: Row,
  prices: { nightlyPrice: number }[],
  guests: number,
  { notice, code }: { notice?: number; code?: { code: string; percent: number } } = {},
): { lines: Line[]; code: string | null } {
  const nights = prices.length;
  const nightsAmount = prices.reduce((total, night) => total + night.nightlyPrice, 0);
  const lines: Line[] = [{ label: 'Nights', for: 'host', amount: nightsAmount }];
  const candidates: Discount[] = [];
  if (nights >= 28) candidates.push({ label: 'Monthly discount', percent: Number(listing.monthly_percent) });
  if (nights >= 7) candidates.push({ label: 'Weekly discount', percent: Number(listing.weekly_percent) });
  if (listing.last_minute_days !== null && listing.last_minute_days !== undefined && notice !== undefined)
    if (notice <= Number(listing.last_minute_days))
      candidates.push({ label: 'Last-minute discount', percent: Number(listing.last_minute_percent) });
  if (code) candidates.push({ label: `Code ${code.code}`, percent: code.percent, code: code.code });
  const amountOf = (discount: Discount) => Math.floor((nightsAmount * discount.percent) / 100);
  let chosen: Discount | undefined;
  for (const candidate of candidates) if (amountOf(candidate) > (chosen ? amountOf(chosen) : 0)) chosen = candidate;
  if (chosen) lines.push({ label: `${chosen.label}, ${chosen.percent}%`, for: 'host', amount: -amountOf(chosen) });
  lines.push({ label: 'Cleaning fee', for: 'host', amount: Number(listing.cleaning_fee) });
  const from = listing.extra_from_guests;
  const extra = from === null || from === undefined ? 0 : guests - Number(from);
  const fee = Number(listing.extra_per_guest ?? 0);
  if (extra > 0 && fee > 0)
    lines.push({
      label: `Extra guests, ${extra} × ${nights} night${nights > 1 ? 's' : ''}`,
      for: 'host',
      amount: extra * nights * fee,
    });
  lines.push(
    {
      label: 'Tourist tax, collected for the city',
      for: 'external',
      amount: guests * nights * Number(listing.tourist_tax),
    },
    { label: "OpenStay's share", for: 'platform', amount: 0 },
  );
  return { lines, code: chosen?.code ?? null };
}

/** A stay's lines, without a code (see `priceStay`). */
export const priceLines = (listing: Row, prices: { nightlyPrice: number }[], guests: number, notice?: number) =>
  priceStay(listing, prices, guests, { notice }).lines;
