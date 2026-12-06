import tzLookup from '@photostructure/tz-lookup';

import { ITimeZoneLocator } from '@Contexts/Listings/Application/Ports/ITimeZoneLocator';

/**
 * The zone a point is in, read from the time zones' boundaries the `@photostructure/tz-lookup` package carries, without asking any
 * outside system: a point at sea answers the nautical zone (`Etc/GMT+2`). Precise to some kilometres at a boundary, which is enough
 * for a home; its host side corrects a zone the boundary got wrong.
 */
export class BoundariesTimeZoneLocator implements ITimeZoneLocator {
  async zoneAt(latitude: number, longitude: number): Promise<string | null> {
    try {
      return tzLookup(latitude, longitude);
    } catch {
      return null;
    }
  }
}
