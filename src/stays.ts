import { daysBetween, today } from './dates';
import { Database, Row } from './db';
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
  { now = Date.now(), exceptBooking }: { now?: number; exceptBooking?: string } = {},
): Promise<{ listing: Row; nights: number; lines: Line[]; total: number }> {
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
  const lines = priceLines(listing, await nightPrices(db, listing, checkIn, checkOut), guests);
  return { listing, nights, lines, total: lines.reduce((total, line) => total + line.amount, 0) };
}

/**
 * A stay's lines: the nights at each one's price; the discount for a longer stay, when one applies,
 * on the nights only and rounded down to the cent (request 16); the cleaning fee; the tourist tax;
 * the platform's share, nothing.
 */
export function priceLines(listing: Row, prices: { nightlyPrice: number }[], guests: number): Line[] {
  const nights = prices.length;
  const nightsAmount = prices.reduce((total, night) => total + night.nightlyPrice, 0);
  const lines: Line[] = [{ label: 'Nights', for: 'host', amount: nightsAmount }];
  const [kind, percent] =
    nights >= 28
      ? ['Monthly', Number(listing.monthly_percent)]
      : nights >= 7
        ? ['Weekly', Number(listing.weekly_percent)]
        : ['', 0];
  const discount = Math.floor((nightsAmount * percent) / 100);
  if (discount > 0) lines.push({ label: `${kind} discount, ${percent}%`, for: 'host', amount: -discount });
  lines.push(
    { label: 'Cleaning fee', for: 'host', amount: Number(listing.cleaning_fee) },
    {
      label: 'Tourist tax, collected for the city',
      for: 'external',
      amount: guests * nights * Number(listing.tourist_tax),
    },
    { label: "OpenStay's share", for: 'platform', amount: 0 },
  );
  return lines;
}
