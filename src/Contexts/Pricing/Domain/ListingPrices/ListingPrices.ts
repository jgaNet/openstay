import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ExtraGuestFeeFields, extraGuestFeeOf } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { ExtraGuestFeeSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/ExtraGuestFeeEvents';
import {
  LastMinuteDiscountFields,
  lastMinuteDiscountOf,
} from '@Contexts/Pricing/Domain/ListingPrices/LastMinuteDiscount';
import { LastMinuteDiscountSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/LastMinuteDiscountEvents';
import { NightlyPriceFields, dayOf, nightlyPricesOf } from '@Contexts/Pricing/Domain/ListingPrices/NightlyPrices';
import { NightlyPricesSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/NightlyPricesEvents';

/** The prices of one listing as Pricing keeps them, in plain values. */
export interface ListingPricesSnapshot {
  id: string;
  listingId: string;
  version: number;
  extraGuestFee: ExtraGuestFeeFields | null;
  lastMinuteDiscount: LastMinuteDiscountFields | null;
}

/**
 * The prices of one listing that Pricing owns: its extra-guest fee and its last-minute discount, each none until its host
 * sets one. They are terms of the listing's price, decided here and nowhere else (docs/adr/0043-the-extra-guest-fee.md,
 * docs/adr/0044-the-last-minute-discount.md). Who may set them is decided by the command that asks, from the listing's host
 * and organisation; the aggregate checks the values themselves.
 */
export class ListingPrices extends AggregateRoot {
  readonly #listingId: string;
  #extraGuestFee: ExtraGuestFeeFields | undefined;
  #lastMinuteDiscount: LastMinuteDiscountFields | undefined;

  private constructor({
    id,
    version,
    listingId,
    extraGuestFee,
    lastMinuteDiscount,
  }: {
    id: Id;
    version: number;
    listingId: string;
    extraGuestFee: ExtraGuestFeeFields | undefined;
    lastMinuteDiscount: LastMinuteDiscountFields | undefined;
  }) {
    super(id, version);
    this.#listingId = listingId;
    this.#extraGuestFee = extraGuestFee;
    this.#lastMinuteDiscount = lastMinuteDiscount;
  }

  /** The prices of a listing with none set yet: its Id is generated here. Nothing is recorded, as nothing is set. */
  static create({ listingId }: { listingId: string }): ListingPrices {
    return new ListingPrices({
      id: Id.generate(),
      version: 0,
      listingId,
      extraGuestFee: undefined,
      lastMinuteDiscount: undefined,
    });
  }

  /** Rebuilds the prices from storage. Records nothing. */
  static fromSnapshot(snapshot: ListingPricesSnapshot): ListingPrices {
    return new ListingPrices({
      id: new Id(snapshot.id),
      version: snapshot.version,
      listingId: snapshot.listingId,
      extraGuestFee: snapshot.extraGuestFee ? { ...snapshot.extraGuestFee } : undefined,
      lastMinuteDiscount: snapshot.lastMinuteDiscount ? { ...snapshot.lastMinuteDiscount } : undefined,
    });
  }

  toSnapshot(): ListingPricesSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      version: this.version,
      extraGuestFee: this.#extraGuestFee ? { ...this.#extraGuestFee } : null,
      lastMinuteDiscount: this.#lastMinuteDiscount ? { ...this.#lastMinuteDiscount } : null,
    };
  }

  /**
   * Sets the extra-guest fee, if it is a fee that can be set (`extraGuestFeeOf` says which). Setting the fee the listing
   * already has changes nothing and records nothing; any other fee records ExtraGuestFeeSet.
   */
  setExtraGuestFee(fields: ExtraGuestFeeFields): IResult<unknown> {
    const fee = extraGuestFeeOf(fields);
    if (fee.isFailure()) return fee;

    const current = this.#extraGuestFee;
    if (
      current &&
      current.fromGuests === fee.data.fromGuests &&
      current.perGuestPerNight === fee.data.perGuestPerNight
    ) {
      return Result.ok();
    }

    this.#extraGuestFee = fee.data;
    this.record(ExtraGuestFeeSetEvent.set({ listingId: this.#listingId, ...fee.data }));
    return Result.ok();
  }

  /**
   * Sets the last-minute discount, if it is one that can be set (`lastMinuteDiscountOf` says which). Setting the discount the
   * listing already has changes nothing and records nothing; any other discount records LastMinuteDiscountSet.
   */
  setLastMinuteDiscount(fields: LastMinuteDiscountFields): IResult<unknown> {
    const discount = lastMinuteDiscountOf(fields);
    if (discount.isFailure()) return discount;

    const current = this.#lastMinuteDiscount;
    if (current && current.withinDays === discount.data.withinDays && current.percent === discount.data.percent) {
      return Result.ok();
    }

    this.#lastMinuteDiscount = discount.data;
    this.record(LastMinuteDiscountSetEvent.set({ listingId: this.#listingId, ...discount.data }));
    return Result.ok();
  }

  /**
   * Sets the price of many nights at once, all or nothing: the nights are checked as a whole (`nightlyPricesOf`), and any
   * one that fails refuses them all. Each night is a season of one night, which replaces an earlier season on that night
   * wherever the listing keeps its seasons; this aggregate does not keep them, it records NightlyPricesSet with the nights
   * in date order. `today` is the day the nights are judged from, the day of now by default.
   */
  setNightlyPrices(prices: readonly NightlyPriceFields[], today: string = dayOf()): IResult<unknown> {
    const checked = nightlyPricesOf(prices, today);
    if (checked.isFailure()) return checked;

    this.record(NightlyPricesSetEvent.set({ listingId: this.#listingId, prices: checked.data }));
    return Result.ok();
  }

  get listingId(): string {
    return this.#listingId;
  }

  /** The fee the listing has, or undefined while its host has set none. */
  get extraGuestFee(): ExtraGuestFeeFields | undefined {
    return this.#extraGuestFee ? { ...this.#extraGuestFee } : undefined;
  }

  /** The last-minute discount the listing has, or undefined while its host has set none. */
  get lastMinuteDiscount(): LastMinuteDiscountFields | undefined {
    return this.#lastMinuteDiscount ? { ...this.#lastMinuteDiscount } : undefined;
  }
}
