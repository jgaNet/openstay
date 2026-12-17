import { RateChange } from './ChannelUpdate';

/** A room type's own nightly price, as the hotel set it on Akoste, in the minor unit of `currency`: what a channel's price is held to. */
export interface ChannelPriceReference {
  nightlyPrice: number;
  currency: string;
}

/** A channel's price below the room type's own nightly price divided by this is not believed. */
export const CHANNEL_PRICE_FLOOR_DIVISOR = 10;
/** A channel's price above the room type's own nightly price times this is not believed. */
export const CHANNEL_PRICE_CEILING_FACTOR = 10;

/**
 * Whether a price the channel manager sent is believable for a room type (ADR 156): from a tenth of the type's own nightly price to ten
 * times it, both included. A webhook held only by a shared key could otherwise price every room at 1 cent, or at a sum nobody books, and
 * Akoste would apply it; a price outside is flagged and applied to nothing, and the hotel sets it on Akoste if it was meant. A price in
 * another currency than the type's, or for a type Akoste does not know, is not held here: Hotels applies neither.
 */
export function withinChannelPriceBounds(
  change: Pick<RateChange, 'price' | 'currency'>,
  reference: ChannelPriceReference | undefined,
): boolean {
  if (!reference || reference.currency !== change.currency || reference.nightlyPrice <= 0) return true;
  return (
    change.price * CHANNEL_PRICE_FLOOR_DIVISOR >= reference.nightlyPrice &&
    change.price <= reference.nightlyPrice * CHANNEL_PRICE_CEILING_FACTOR
  );
}
