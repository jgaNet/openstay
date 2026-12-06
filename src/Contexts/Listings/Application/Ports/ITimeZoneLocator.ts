/**
 * Which time zone a point is in: the port placing a listing goes through to read its times where the home is, named for what it
 * decides. Given a point in degrees, it answers the name of a zone of the tz database (`Indian/Reunion`), or `null` when it knows none;
 * the listing validates the name as any other and keeps the zone it had when the name is not one (feature arrival-held-payout).
 */
export interface ITimeZoneLocator {
  zoneAt(latitude: number, longitude: number): Promise<string | null>;
}
