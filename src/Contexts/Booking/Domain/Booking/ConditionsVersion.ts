import type { BookingLine } from '@Contexts/Booking/Domain/Booking/Booking';
import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { HouseRules } from '@Contexts/Booking/Domain/HouseRules';

/**
 * One version of the conditions a booking was under: the stay, its guests, the lines and the cancellation policy and house
 * rules it had, and who brought them in and when. The first version is the booking's own, brought in by its traveller when
 * the booking is made; each change of dates adds one, brought in by the traveller who changed them. A version is never
 * changed once it is there (docs/adr/0026-the-conditions-as-they-were-accepted.md).
 */
export interface ConditionsVersion {
  since: Date;
  by: string;
  stay: NightRange;
  guests: number;
  lines: BookingLine[];
  cancellationPolicy: string;
  houseRules: HouseRules;
}

/** A version as it is stored: plain values, its moment as an ISO 8601 time, and the stay as its two days. */
export interface ConditionsVersionSnapshot {
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: BookingLine[];
  cancellationPolicy: string;
  houseRules: HouseRules;
}

/**
 * The conditions of a booking made before its versions were kept: the one version its row records, brought in by its
 * traveller at its creation. A booking changed before the versions were kept has no record of the conditions it was
 * under before its change; they are not invented, and the one version the row records is the only one shown
 * (docs/adr/0026-the-conditions-as-they-were-accepted.md).
 */
export function storedConditionsVersion(stored: ConditionsVersionSnapshot): ConditionsVersionSnapshot[] {
  return [{ ...stored, lines: stored.lines.map(line => ({ ...line })), houseRules: { ...stored.houseRules } }];
}
