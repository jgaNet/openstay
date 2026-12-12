import { OutsideStayView } from '@Contexts/Booking/Domain/OutsideStay/OutsideStayReadModels';

/** The stays taken elsewhere as the screens read them (the outside-stays storm): read models, never aggregates. */
export interface IOutsideStayQueries {
  /** The stays of the listing, whatever their status, by first night, then id. */
  ofListing(listingId: string): Promise<OutsideStayView[]>;
  /** The stays of the host's listings that share a night with [from, to), whatever their status, by first night, then listing, then id. */
  ofHostBetween(hostId: string, from: string, to: string): Promise<OutsideStayView[]>;
}
