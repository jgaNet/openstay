/**
 * Which time zone a visit's place is in (the storm visit-reminder-push): the port the reminders' sweep goes through to read a visit's
 * hour on its place's clocks, named for what it decides. Given a point in degrees, it answers the name of a zone of the tz database
 * (`Europe/Paris`), or `null` when it knows none; the trip then reads the hour in Akoste's own zone.
 */
export interface IVisitTimeZones {
  zoneAt(latitude: number, longitude: number): Promise<string | null>;
}
