import { ICalendars } from '@Contexts/Booking/Application/Ports/ICalendars';

/**
 * The calendars as they are today: no night is blocked and no request or booking holds one, because the calendar
 * that would keep them is not built yet (ADR 4). Every listing can give every night, so a search keeps all of them.
 * The calendar feature replaces this adapter with one that reads the nights it keeps.
 */
export class NothingBlocked implements ICalendars {
  async canGiveNights(): Promise<boolean> {
    return true;
  }
}
