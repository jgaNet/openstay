import { Currency, DEFAULT_CURRENCY } from '@SharedKernel/Domain/Money';
import { IResult, Result } from '@Architecture/Domain';

import { QuotedListing, stayLines, stayQuotable } from './Quote';
import { CARD_FEE_LABEL, QuoteLine, QuoteNight, StayPriceView, totalOf } from './QuoteReadModels';
import { QuoteStay } from './QuoteStay';

/**
 * What a stay would cost, for anyone who asks (ADR 102): the rules a quote applies (the listing published, the guests within
 * its capacity, the stay within its window, its arrival days and its lengths, the nights free), except the one about the
 * traveller, since there is none; the lines a quote would have, from what Pricing stated; and the card fee on their total
 * where the country passes it on. Nothing is kept and nothing is recorded: a booking is made from a quote, which a signed-in
 * traveller asks for and which holds its terms until it expires.
 */
export function priceStay({
  listing,
  stay,
  nightsFree,
  prices,
  nightlyPrices,
  promotionCode = null,
  touristTax,
  cardFee,
  at,
}: {
  listing: QuotedListing;
  stay: QuoteStay;
  nightsFree: boolean;
  /** The lines Pricing states for the stay (ADR 45). */
  prices: QuoteLine[];
  nightlyPrices: QuoteNight[];
  promotionCode?: string | null;
  touristTax?: number;
  /** The card fee Pricing states on the other lines' total, or `null` where the country does not pass it on (feature 90). */
  cardFee: number | null;
  at: Date;
}): IResult<StayPriceView> {
  const quotable = stayQuotable({ listing, stay, nightsFree, at });
  if (quotable.isFailure()) return Result.fail(quotable.error);
  const currency = Currency.create(listing.currency ?? DEFAULT_CURRENCY);
  if (currency.isFailure()) return Result.fail(currency.error);

  const lines = stayLines({ listing, stay, prices, touristTax });
  if (cardFee !== null) lines.push({ label: CARD_FEE_LABEL, for: 'external', amount: cardFee });

  return Result.ok({
    listingId: listing.id,
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    guests: stay.guests,
    children: stay.children,
    nights: stay.nights,
    lines,
    nightlyPrices: nightlyPrices.map(night => ({ ...night })),
    total: totalOf(lines),
    currency: currency.data.code,
    cancellationPolicy: listing.cancellationPolicy,
    houseRules: { ...listing.houseRules },
    code: promotionCode,
    at: at.toISOString(),
  });
}
