import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { ListingCaller } from '@SharedKernel/Domain';

import { Discounts } from './Discounts';
import { ExtraGuestFee } from './ExtraGuestFee';
import { LastMinuteDiscount } from './LastMinuteDiscount';
import {
  ExtraGuestFeeSetEvent,
  DiscountsSetEvent,
  LastMinuteDiscountSetEvent,
  NightlyPricesSetEvent,
  SeasonalPriceSetEvent,
  SeasonalPricesClearedEvent,
} from './ListingPricesEvents';
import { ListingIsArchived, ListingIsFree, NotYourListing } from './PricingExceptions';
import { NightlyPrices } from './NightlyPrices';
import { NightRange } from './NightRange';
import { PricedNight, Season, SeasonalPrices } from './SeasonalPrices';

/**
 * Who may price a listing, as Listings states it when the command runs (ADR 27): the listing's host, who acts on the listing
 * for its host (the caller, and whether it manages the organisation the listing is in), and whether the listing is archived.
 */
export interface ListingAccess {
  hostId: Id;
  by: ListingCaller;
  archived: boolean;
  /** Whether the host hosts the listing for free (the free-hosting storm): no price is set on it while it is. */
  free: boolean;
}

export interface ListingPricesSnapshot {
  id: string;
  listingId: string;
  /** The nights the host priced differently from the nightly price, one price each. */
  seasonalPrices: PricedNight[];
  discounts: { weeklyPercent: number; monthlyPercent: number };
  /** The extra guest fee, or `null` until the host sets one. */
  extraGuests: { fromGuests: number; perGuestPerNight: number } | null;
  /** The last-minute discount, or `null` until the host sets one. */
  lastMinute: { withinDays: number; percent: number } | null;
  /** As stored: validated by `fromSnapshot`, never trusted. */
  version: number;
}

/**
 * The prices of one listing: its seasons, its weekly and monthly discounts, its extra guest fee and its last-minute discount.
 * The host of the listing sets them, or a manager of the organisation it is in; a viewer and anyone else sets nothing. The
 * nightly price itself is the listing's own, read from Listings. A refused change is a failed Result, and a quote or a booking
 * given before keeps the prices it showed.
 */
export class ListingPrices extends AggregateRoot {
  readonly #listingId: string;
  #seasonalPrices: SeasonalPrices;
  #discounts: Discounts;
  #extraGuests: ExtraGuestFee | null;
  #lastMinute: LastMinuteDiscount | null;

  private constructor(
    id: Id,
    listingId: string,
    seasonalPrices: SeasonalPrices,
    discounts: Discounts,
    extraGuests: ExtraGuestFee | null,
    lastMinute: LastMinuteDiscount | null,
    version: number,
  ) {
    super(id, version);
    this.#listingId = listingId;
    this.#seasonalPrices = seasonalPrices;
    this.#discounts = discounts;
    this.#extraGuests = extraGuests;
    this.#lastMinute = lastMinute;
  }

  /** The prices of a listing that has none set yet: its nightly price on every night, and no discount, fee or last-minute discount. */
  static create({ listingId }: { listingId: string }): ListingPrices {
    return new ListingPrices(Id.generate(), listingId, SeasonalPrices.unset(), Discounts.unset(), null, null, 0);
  }

  /** Rebuilds the prices from storage. It records nothing: a stored price is not a new fact. */
  static fromSnapshot(snapshot: ListingPricesSnapshot): ListingPrices {
    const discounts = Discounts.create(snapshot.discounts);
    if (discounts.isFailure()) throw new Error(`Listing prices ${snapshot.id} hold invalid discounts`);

    const extraGuests = snapshot.extraGuests ? ExtraGuestFee.create(snapshot.extraGuests) : null;
    if (extraGuests && extraGuests.isFailure()) {
      throw new Error(`Listing prices ${snapshot.id} hold an invalid extra guest fee`);
    }

    const lastMinute = snapshot.lastMinute ? LastMinuteDiscount.create(snapshot.lastMinute) : null;
    if (lastMinute && lastMinute.isFailure()) {
      throw new Error(`Listing prices ${snapshot.id} hold an invalid last-minute discount`);
    }

    return new ListingPrices(
      new Id(snapshot.id),
      snapshot.listingId,
      SeasonalPrices.fromNights(snapshot.seasonalPrices),
      discounts.data,
      extraGuests ? extraGuests.data : null,
      lastMinute ? lastMinute.data : null,
      snapshot.version,
    );
  }

  get listingId(): string {
    return this.#listingId;
  }

  get seasonalPrices(): SeasonalPrices {
    return this.#seasonalPrices;
  }

  get discounts(): Discounts {
    return this.#discounts;
  }

  get extraGuests(): ExtraGuestFee | null {
    return this.#extraGuests;
  }

  get lastMinute(): LastMinuteDiscount | null {
    return this.#lastMinute;
  }

  /**
   * The host sets a nightly price for a range of nights, at any time until the listing is archived. Each night of the range
   * takes the price, whatever price it had before: a later season replaces an earlier one on the nights they share.
   */
  setSeasonalPrice(access: ListingAccess, season: Season): IResult<undefined> {
    const owned = this.ownedBy(access);
    if (owned.isFailure()) return owned;
    if (access.archived) return Result.fail(new ListingIsArchived());
    if (access.free) return Result.fail(new ListingIsFree());

    this.#seasonalPrices = this.#seasonalPrices.set(season);
    this.record(SeasonalPriceSetEvent.set({ listingId: this.#listingId }));
    return Result.ok();
  }

  /**
   * The host sets the nightly price of each night given, at any time until the listing is archived: each night takes its price,
   * replacing the one it had, and the nights not given keep theirs. The change is all or nothing: the nights were checked whole.
   */
  setNightlyPrices(access: ListingAccess, prices: NightlyPrices): IResult<undefined> {
    const owned = this.ownedBy(access);
    if (owned.isFailure()) return owned;
    if (access.archived) return Result.fail(new ListingIsArchived());
    if (access.free) return Result.fail(new ListingIsFree());

    this.#seasonalPrices = this.#seasonalPrices.setNights(prices.nights);
    this.record(NightlyPricesSetEvent.set({ listingId: this.#listingId }));
    return Result.ok();
  }

  /** The host clears a range of nights, at any time until the listing is archived: those nights go back to the nightly price. */
  clearSeasonalPrices(access: ListingAccess, range: NightRange): IResult<undefined> {
    const owned = this.ownedBy(access);
    if (owned.isFailure()) return owned;
    if (access.archived) return Result.fail(new ListingIsArchived());

    this.#seasonalPrices = this.#seasonalPrices.clear(range);
    this.record(SeasonalPricesClearedEvent.set({ listingId: this.#listingId }));
    return Result.ok();
  }

  /**
   * The host sets the weekly and the monthly discounts, at any time until the listing is archived. A stay priced before keeps
   * the discount it showed, and so does a booking made from it.
   */
  setDiscounts(access: ListingAccess, discounts: Discounts): IResult<undefined> {
    const owned = this.ownedBy(access);
    if (owned.isFailure()) return owned;
    if (access.archived) return Result.fail(new ListingIsArchived());
    if (access.free) return Result.fail(new ListingIsFree());

    this.#discounts = discounts;
    this.record(DiscountsSetEvent.set({ listingId: this.#listingId }));
    return Result.ok();
  }

  /**
   * The host sets the guests the listing's price includes and the fee for each guest above them, at any time until the listing
   * is archived. A quote given before keeps the fee it showed.
   */
  setExtraGuestFee(access: ListingAccess, fee: ExtraGuestFee): IResult<undefined> {
    const owned = this.ownedBy(access);
    if (owned.isFailure()) return owned;
    if (access.archived) return Result.fail(new ListingIsArchived());
    if (access.free) return Result.fail(new ListingIsFree());

    this.#extraGuests = fee;
    this.record(ExtraGuestFeeSetEvent.set({ listingId: this.#listingId }));
    return Result.ok();
  }

  /**
   * The host sets the last-minute discount, at any time until the listing is archived. A stay priced from now on takes it on
   * the stays that start within its days; a quote or a booking given before keeps the discount it showed.
   */
  setLastMinuteDiscount(access: ListingAccess, discount: LastMinuteDiscount): IResult<undefined> {
    const owned = this.ownedBy(access);
    if (owned.isFailure()) return owned;
    if (access.archived) return Result.fail(new ListingIsArchived());
    if (access.free) return Result.fail(new ListingIsFree());

    this.#lastMinute = discount;
    this.record(LastMinuteDiscountSetEvent.set({ listingId: this.#listingId }));
    return Result.ok();
  }

  toSnapshot(): ListingPricesSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      seasonalPrices: this.#seasonalPrices.nights,
      discounts: {
        weeklyPercent: this.#discounts.value.weeklyPercent,
        monthlyPercent: this.#discounts.value.monthlyPercent,
      },
      extraGuests: this.#extraGuests
        ? {
            fromGuests: this.#extraGuests.fromGuests,
            perGuestPerNight: this.#extraGuests.perGuestPerNight,
          }
        : null,
      lastMinute: this.#lastMinute
        ? { withinDays: this.#lastMinute.withinDays, percent: this.#lastMinute.percent }
        : null,
      version: this.version,
    };
  }

  /** The host of the listing changes its prices, and so does a manager of the organisation it is in: the access says whether it manages it. */
  private ownedBy(access: ListingAccess): IResult<undefined> {
    const actsForHost = access.hostId.equals(access.by.id) || access.by.managesOrganisation;
    return actsForHost ? Result.ok() : Result.fail(new NotYourListing());
  }
}
