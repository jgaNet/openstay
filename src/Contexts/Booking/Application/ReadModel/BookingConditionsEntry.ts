import { HouseRules, QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';

/**
 * One version of the conditions a booking was under, as its traveller and its host read it (ADR 29): the version's number from 1,
 * when it began (`since`), who brought it (`by`, an account id), and the stay, the guests, the lines, the total, the policy and the
 * house rules it had. Versions are read oldest first, and a version never changes.
 */
export interface BookingConditionsEntry {
  version: number;
  since: string;
  by: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  lines: QuoteLine[];
  total: number;
  cancellationPolicy: string;
  houseRules: HouseRules;
}
