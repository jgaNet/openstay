import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ExtraGuestFee, ExtraGuestFeeFields } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { ExtraGuestFeeSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/ListingPricesEvents';

/** What the database holds of the terms of one listing's price, as last written. */
export interface ListingPricesSnapshot {
  id: string;
  listingId: string;
  extraGuests: ExtraGuestFeeFields | null;
  version: number;
}

/**
 * The terms of one listing's price that Pricing decides: today the fee per guest above the ones the price includes, none until the
 * host sets it. The host's right to set it is the caller's to establish (Listings knows who hosts a listing); the aggregate keeps
 * the terms and records the fact. A quote or a booking given before keeps what it showed.
 */
export class ListingPrices extends AggregateRoot {
  readonly listingId: string;
  #extraGuests: ExtraGuestFee | null;

  private constructor(id: Id, listingId: string, extraGuests: ExtraGuestFee | null, version: number) {
    super(id, version);
    this.listingId = listingId;
    this.#extraGuests = extraGuests;
  }

  /** The terms of a listing nobody has priced yet: no fee. */
  static create({ listingId }: { listingId: string }): ListingPrices {
    return new ListingPrices(Id.generate(), listingId, null, 0);
  }

  static fromSnapshot(snapshot: ListingPricesSnapshot): ListingPrices {
    return new ListingPrices(
      new Id(snapshot.id),
      snapshot.listingId,
      snapshot.extraGuests ? ExtraGuestFee.fromSnapshot(snapshot.extraGuests) : null,
      snapshot.version,
    );
  }

  get extraGuests(): ExtraGuestFeeFields | null {
    return this.#extraGuests ? { ...this.#extraGuests.details } : null;
  }

  /** Sets the fee per extra guest, replacing the one before. */
  setExtraGuestFee({ fee }: { fee: ExtraGuestFee }): IResult<unknown> {
    this.#extraGuests = fee;
    this.record(ExtraGuestFeeSetEvent.set({ listingId: this.listingId, ...fee.details }));
    return Result.ok();
  }

  toSnapshot(): ListingPricesSnapshot {
    return { id: this._id.value, listingId: this.listingId, extraGuests: this.extraGuests, version: this.version };
  }
}
