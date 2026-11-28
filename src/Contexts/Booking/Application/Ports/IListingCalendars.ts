import { Stay } from '@Contexts/Booking/Domain/Search/Search';

/** Whether a listing's calendar allows every night of a stay at `at`: no night blocked by its host, none held or booked. */
export interface IListingCalendars {
  canGiveEveryNight(listingId: string, stay: Stay, at: Date): Promise<boolean>;
}
