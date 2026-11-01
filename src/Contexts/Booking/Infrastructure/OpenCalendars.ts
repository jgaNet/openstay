import { IListingCalendars } from '@Contexts/Booking/Application/Ports/IListingCalendars';

/**
 * The calendars of the listings as they are before any night is blocked or held: no host has blocked a night and
 * no booking holds one yet, so every listing gives every night. The calendar feature replaces this adapter with
 * the aggregate that keeps those nights; the search does not change when it does.
 */
export class OpenCalendars implements IListingCalendars {
  async canGiveEveryNight(): Promise<boolean> {
    return true;
  }
}
