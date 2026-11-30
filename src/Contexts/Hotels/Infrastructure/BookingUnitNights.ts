import { ICalendarNightQueries } from '@Contexts/Booking/Domain/Calendar/Ports/ICalendarNightQueries';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { NightState } from '@Contexts/Hotels/Domain/Nights';

/**
 * Answers Hotels' UnitNights from Booking's read of its calendars (ADR 23, ADR 109): what each night of each unit is, as the unit's
 * calendar says it at the instant asked. Booking keeps the rule of what a night is; this adapter only translates its answer.
 */
export class BookingUnitNights implements IUnitNights {
  constructor(private readonly calendars: ICalendarNightQueries) {}

  async statesOf(unitIds: string[], nights: string[], at: Date): Promise<Map<string, NightState[]>> {
    const answers = await this.calendars.nightStatesOf(unitIds, nights, at);
    return new Map(answers.map(answer => [answer.listingId, answer.nights.map(night => night.state)]));
  }
}
