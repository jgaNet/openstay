import { IResult, Result } from '@Architecture/Domain';

import { ExtraGuestFeeCopy, IExtraGuestFeeCopies } from '@Contexts/Listings/Domain/Listing/Ports/IExtraGuestFeeCopies';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/** Listings' copy of each listing's extra-guest fee, in the application's database; one row per listing, replaced whole. */
export class PostgresExtraGuestFeeCopies implements IExtraGuestFeeCopies {
  constructor(private readonly db: PostgresDatabase) {}

  async record(listingId: string, fee: ExtraGuestFeeCopy): Promise<IResult<unknown>> {
    try {
      await this.db.writer.run(
        `INSERT INTO listing_extra_guest_fees (listing_id, from_guests, per_guest_per_night) VALUES (?, ?, ?)
         ON CONFLICT (listing_id) DO UPDATE SET from_guests = EXCLUDED.from_guests, per_guest_per_night = EXCLUDED.per_guest_per_night`,
        listingId,
        fee.fromGuests,
        fee.perGuestPerNight,
      );
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}
