import { IResult, Result } from '@Architecture/Domain';

import { IStayPrices, PricedLines, PricedStay } from '@Contexts/Booking/Application/Ports/IStayPrices';

/**
 * The lines Pricing states for a stay, or none for a listing hosted for free (the free-hosting storm): a free stay asks Pricing
 * nothing, neither its nights, nor a city's tourist tax, nor a promotion code, and every one of its nights is priced 0.
 */
export async function stayPricesOf(
  prices: IStayPrices,
  listing: { id: string; nightlyPrice: number; free?: boolean },
  stay: PricedStay & { nights: string[] },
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
  return prices.linesOf(
    listing.id,
    listing.nightlyPrice,
    { checkIn, checkOut, guests, children, city, touristTax },
    at,
    code,
  );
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
