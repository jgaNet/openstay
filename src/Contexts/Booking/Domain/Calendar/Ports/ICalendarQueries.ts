import { CalendarSource } from '@Contexts/Booking/Domain/Calendar/CalendarReadModels';

/**
 * What a secret calendar address reads, from the store: the calendar it is the address of, as the calendar file needs it,
 * or null when no listing's calendar has that address, or no longer has it (feature 95). Read by the export query only.
 */
export interface ICalendarQueries {
  findExportBySecret(secret: string): Promise<CalendarSource | null>;
}
