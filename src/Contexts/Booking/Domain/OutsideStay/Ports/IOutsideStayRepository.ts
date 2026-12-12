import { IResult } from '@Architecture/Domain';

import { OutsideStay } from '@Contexts/Booking/Domain/OutsideStay/OutsideStay';

/** The stays taken elsewhere as aggregates (the outside-stays storm): loaded and saved whole, one at a time. */
export interface IOutsideStayRepository {
  findById(id: string): Promise<OutsideStay | null>;
  /** The stays of the listing that follow an event of an outside calendar and still stand, in no order. */
  findImportedByListing(listingId: string): Promise<OutsideStay[]>;
  /** The stays of the host's listings whose guest's name is still kept, in no order. */
  findKeepingGuestOf(hostId: string): Promise<OutsideStay[]>;
  /** The stays whose guest's name is still kept and that ended on or before the day (YYYY-MM-DD), in no order. */
  findKeepingGuestEndedBy(day: string): Promise<OutsideStay[]>;
  /** Stores version + 1, and refuses a stay no longer at the version it was read at, or a second stay standing for one event. */
  save(stay: OutsideStay): Promise<IResult<undefined>>;
}
