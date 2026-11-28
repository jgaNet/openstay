import { QueryHandler } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { CalendarFile, CalendarSource } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';
import { calendarFileOf } from '@Contexts/Booking/Domain/Calendar/CalendarFile';
import { ICalendarQueries } from '@Contexts/Booking/Domain/Calendar/Ports/ICalendarQueries';

export type ExportCalendarQuery = { secret: string };

/**
 * The calendar file of the listing whose secret address this is, as of today (feature 95). Anyone may read it, with no
 * sign-in: the address is the key. An address that is not, or no longer, a listing's is not there.
 */
export class ExportCalendarQueryHandler extends QueryHandler<
  ICalendarQueries,
  ExportCalendarQuery,
  IResult<CalendarFile>
> {
  constructor(
    calendars: ICalendarQueries,
    private readonly clock: Clock,
  ) {
    super(calendars);
  }

  async execute({ secret }: ExportCalendarQuery): Promise<IResult<CalendarFile>> {
    const source: CalendarSource | null = await this.queries.findExportBySecret(secret);
    if (!source) return Result.fail(new NotFoundException('Booking', 'Calendar not found'));

    return Result.ok(calendarFileOf(source, this.clock()));
  }
}
