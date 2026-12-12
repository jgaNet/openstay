import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IOutsideCalendarQueries } from '@Contexts/Booking/Domain/Calendar/Ports/IOutsideCalendarQueries';

/** The outside calendars a listing follows, read from the calendars' own table (`outside_calendars`, feature 96). */
export class PostgresOutsideCalendarQueries implements IOutsideCalendarQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async followsOutsideCalendars(listingId: string): Promise<boolean> {
    return (
      (await this.database.get('SELECT 1 FROM outside_calendars WHERE listing_id = ? LIMIT 1', listingId)) !== undefined
    );
  }
}
