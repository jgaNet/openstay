import tzLookup from '@photostructure/tz-lookup';

import { IVisitTimeZones } from '@Contexts/Trips/Application/Ports/IVisitTimeZones';

/**
 * The zone a visit's place is in, read from the time zones' boundaries the `@photostructure/tz-lookup` package carries, without asking
 * any outside system: precise to some kilometres at a boundary, which is enough to ring a reminder before a visit.
 */
export class BoundariesVisitTimeZones implements IVisitTimeZones {
  async zoneAt(latitude: number, longitude: number): Promise<string | null> {
    try {
      return tzLookup(latitude, longitude);
    } catch {
      return null;
    }
  }
}
