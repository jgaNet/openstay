import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ExtraGuestFee, ExtraGuestFeeFields } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import {
  LastMinuteDiscount,
  LastMinuteDiscountFields,
} from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { NightlyPrices, NightPriceFields } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';
import {
  ExtraGuestFeeSetEvent,
  LastMinuteDiscountSetEvent,
  NightlyPricesSetEvent,
} from '@Contexts/Pricing/Domain/ListingPrices/Events/ListingPricesEvents';

/** What the database holds of the terms of one listing's price, as last written. */
export interface ListingPricesSnapshot {
  id: string;
  listingId: string;
  extraGuests: ExtraGuestFeeFields | null;
  lastMinute: LastMinuteDiscountFields | null;
  /** The nights priced one by one (feature 45), in date order; none for a listing priced before them. */
  nights: NightPriceFields[];
  version: number;
}

/**
 * The terms of one listing's price that Pricing decides: the fee per guest above the ones the price includes, and the last-minute
 * discount, each none until the host sets it. The host's right to set them is the caller's to establish (Listings knows who hosts a
 * listing); the aggregate keeps the terms and records the fact. A quote or a booking given before keeps what it showed.
 */
export class ListingPrices extends AggregateRoot {
  readonly listingId: string;
  #extraGuests: ExtraGuestFee | null;
  #lastMinute: LastMinuteDiscount | null;
  #nights: NightlyPrices;

  private constructor(
    id: Id,
    listingId: string,
    extraGuests: ExtraGuestFee | null,
    lastMinute: LastMinuteDiscount | null,
    nights: NightlyPrices,
    version: number,
  ) {
    super(id, version);
    this.listingId = listingId;
    this.#extraGuests = extraGuests;
    this.#lastMinute = lastMinute;
    this.#nights = nights;
  }

  /** The terms of a listing nobody has priced yet: no fee and no last-minute discount. */
  static create({ listingId }: { listingId: string }): ListingPrices {
    return new ListingPrices(Id.generate(), listingId, null, null, NightlyPrices.none(), 0);
  }

  static fromSnapshot(snapshot: ListingPricesSnapshot): ListingPrices {
    return new ListingPrices(
      new Id(snapshot.id),
      snapshot.listingId,
      snapshot.extraGuests ? ExtraGuestFee.fromSnapshot(snapshot.extraGuests) : null,
      snapshot.lastMinute ? LastMinuteDiscount.fromSnapshot(snapshot.lastMinute) : null,
      NightlyPrices.fromSnapshot(snapshot.nights),
      snapshot.version,
    );
  }

  get extraGuests(): ExtraGuestFeeFields | null {
    return this.#extraGuests ? { ...this.#extraGuests.details } : null;
  }

  get lastMinute(): LastMinuteDiscountFields | null {
    return this.#lastMinute ? { ...this.#lastMinute.details } : null;
  }

  /** The nights priced one by one, in date order. */
  get nights(): NightPriceFields[] {
    return this.#nights.details;
  }

  /**
   * Prices many nights at once, each a season of one night: a night given replaces the price it had; the others keep theirs. The
   * nights come checked as a whole (NightlyPrices), so either all of them take their price or, refused before, none does.
   */
  setNightlyPrices({ prices }: { prices: NightlyPrices }): IResult<unknown> {
    this.#nights = this.#nights.with(prices);
    this.record(NightlyPricesSetEvent.set({ listingId: this.listingId, prices: prices.details }));
    return Result.ok();
  }

  /** Sets the fee per extra guest, replacing the one before. */
  setExtraGuestFee({ fee }: { fee: ExtraGuestFee }): IResult<unknown> {
    this.#extraGuests = fee;
    this.record(ExtraGuestFeeSetEvent.set({ listingId: this.listingId, ...fee.details }));
    return Result.ok();
  }

  /** Sets the last-minute discount, replacing the one before. */
  setLastMinuteDiscount({ discount }: { discount: LastMinuteDiscount }): IResult<unknown> {
    this.#lastMinute = discount;
    this.record(LastMinuteDiscountSetEvent.set({ listingId: this.listingId, ...discount.details }));
    return Result.ok();
  }

  toSnapshot(): ListingPricesSnapshot {
    return {
      id: this._id.value,
      listingId: this.listingId,
      extraGuests: this.extraGuests,
      lastMinute: this.lastMinute,
      nights: this.nights,
      version: this.version,
    };
  }
}
