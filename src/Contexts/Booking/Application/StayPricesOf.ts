import { IResult, Result } from '@Architecture/Domain';

import { IStayPrices, PricedLines, PricedStay } from '@Contexts/Booking/Application/Ports/IStayPrices';

/**
 * The lines Pricing states for a stay, or none for a listing hosted for free (the free-hosting storm): a free stay asks Pricing
 * nothing, neither its nights, nor a city's tourist tax, nor a promotion code, and every one of its nights is priced 0.
 */
export async function stayPricesOf(
  prices: IStayPrices,
  listing: { id: string; nightlyPrice: number; free?: boolean; venue?: { attendees: number } | null },
  stay: PricedStay & { nights: string[]; sleepers?: number },
  at: Date,
  code: string | null,
): Promise<IResult<PricedLines>> {
  if (listing.free) {
    return Result.ok({
      lines: [],
      nightlyPrices: stay.nights.map(date => ({ date, price: 0 })),
      promotionCode: null,
      touristTax: 0,
    });
  }
  const { checkIn, checkOut, guests, children, city, touristTax } = stay;
  const priced = await prices.linesOf(
    listing.id,
    listing.nightlyPrice,
    { checkIn, checkOut, guests, children, city, touristTax },
    at,
    code,
  );
  if (!listing.venue || priced.isFailure()) return priced;

  // At a venue the tourist tax is owed per sleeper and night, not per person received: a venue whose event sleeps nobody owes none,
  // and one that sleeps some owes the city's tax for them, by the city's rules, as a stay of that many guests would (the event-venues storm).
  const sleepers = stay.sleepers ?? 0;
  if (sleepers === 0) return Result.ok({ ...priced.data, touristTax: 0 });
  const slept = await prices.linesOf(
    listing.id,
    listing.nightlyPrice,
    { checkIn, checkOut, guests: sleepers, children: 0, city, touristTax },
    at,
    null,
  );
  if (slept.isFailure()) return slept;
  return Result.ok({ ...priced.data, touristTax: slept.data.touristTax });
}

/** The card fee a stay passes on, or none for a free stay: nothing is paid, so no card is charged (the free-hosting storm). */
export async function cardFeeOfStay(
  prices: IStayPrices,
  listing: { country: string; currency: string; free?: boolean },
  total: number,
): Promise<IResult<number | null>> {
  if (listing.free) return Result.ok(null);
  return prices.cardFeeOf(listing.country, listing.currency, total);
}
