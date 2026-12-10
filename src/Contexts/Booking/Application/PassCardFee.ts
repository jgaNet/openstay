import { IResult, Result } from '@Architecture/Domain';

import { Quote } from '@Contexts/Booking/Domain/Quote/Quote';
import { IStayPrices } from '@Contexts/Booking/Application/Ports/IStayPrices';

/**
 * Gives a quote its card fee line when the listing's country is one where the fee is passed on (feature 90): Pricing states the
 * fee on the quote's other lines, and the quote keeps it from then on, whatever the list of countries says afterwards. A quote for
 * any other country is left as it is. The provider not answering is a failed Result, and the quote is not given.
 */
export async function passCardFee(
  quote: Quote,
  listing: { country: string; currency: string; free?: boolean },
  prices: IStayPrices,
): Promise<IResult<undefined>> {
  // A free stay is paid by nobody: no card is charged, and no fee passed on (the free-hosting storm).
  if (listing.free) return Result.ok();
  const fee = await prices.cardFeeOf(listing.country, listing.currency, quote.totalWithoutCardFee);
  if (fee.isFailure()) return Result.fail(fee.error);
  if (fee.data === null) return Result.ok();
  return quote.passCardFee(fee.data);
}
