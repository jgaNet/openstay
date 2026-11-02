import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ExtraGuestFeeFields, extraGuestFeeOf } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFee';
import { ExtraGuestFeeSetEvent } from '@Contexts/Pricing/Domain/ListingPrices/Events/ExtraGuestFeeEvents';

/** The prices of one listing as Pricing keeps them, in plain values. */
export interface ListingPricesSnapshot {
  id: string;
  listingId: string;
  version: number;
  extraGuestFee: ExtraGuestFeeFields | null;
}

/**
 * The prices of one listing that Pricing owns: its extra-guest fee, none until its host sets one. The fee is a term of
 * the listing's price, decided here and nowhere else (docs/adr/0043-the-extra-guest-fee.md). Who may set it is decided by
 * the command that asks, from the listing's host and organisation; the aggregate checks the fee itself.
 */
export class ListingPrices extends AggregateRoot {
  readonly #listingId: string;
  #extraGuestFee: ExtraGuestFeeFields | undefined;

  private constructor({
    id,
    version,
    listingId,
    extraGuestFee,
  }: {
    id: Id;
    version: number;
    listingId: string;
    extraGuestFee: ExtraGuestFeeFields | undefined;
  }) {
    super(id, version);
    this.#listingId = listingId;
    this.#extraGuestFee = extraGuestFee;
  }

  /** The prices of a listing with none set yet: its Id is generated here. Nothing is recorded, as nothing is set. */
  static create({ listingId }: { listingId: string }): ListingPrices {
    return new ListingPrices({ id: Id.generate(), version: 0, listingId, extraGuestFee: undefined });
  }

  /** Rebuilds the prices from storage. Records nothing. */
  static fromSnapshot(snapshot: ListingPricesSnapshot): ListingPrices {
    return new ListingPrices({
      id: new Id(snapshot.id),
      version: snapshot.version,
      listingId: snapshot.listingId,
      extraGuestFee: snapshot.extraGuestFee ? { ...snapshot.extraGuestFee } : undefined,
    });
  }

  toSnapshot(): ListingPricesSnapshot {
    return {
      id: this._id.value,
      listingId: this.#listingId,
      version: this.version,
      extraGuestFee: this.#extraGuestFee ? { ...this.#extraGuestFee } : null,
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

  get listingId(): string {
    return this.#listingId;
  }

  /** The fee the listing has, or undefined while its host has set none. */
  get extraGuestFee(): ExtraGuestFeeFields | undefined {
    return this.#extraGuestFee ? { ...this.#extraGuestFee } : undefined;
  }
}
