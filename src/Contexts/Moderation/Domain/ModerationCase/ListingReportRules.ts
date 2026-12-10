import { IResult, Result } from '@Architecture/Domain';

import { InvalidListingReportDetails, InvalidListingReportReason } from './ModerationCaseExceptions';

/** Why a listing is reported: one of these, as the reporter chose it. */
export const LISTING_REPORT_REASONS = [
  'inaccurate',
  'scam',
  'offensive',
  'unsafe',
  'asked-for-money',
  'other',
] as const;
export type ListingReportReason = (typeof LISTING_REPORT_REASONS)[number];

/** The details of a report are at most this many characters, counted as written. */
export const LISTING_REPORT_DETAILS_MAX = 1000;

/** A reason is one of the list; anything else is refused by name. */
export function checkListingReportReason(raw: unknown): IResult<ListingReportReason> {
  if (typeof raw !== 'string' || !(LISTING_REPORT_REASONS as readonly string[]).includes(raw)) {
    return Result.fail(new InvalidListingReportReason(typeof raw === 'string' ? raw : null));
  }
  return Result.ok(raw as ListingReportReason);
}

/** The details, if any: none, or an empty text, is kept as `null`; more than the maximum is refused. */
export function checkListingReportDetails(raw: unknown): IResult<string | null> {
  if (raw === undefined || raw === null) return Result.ok(null);
  if (typeof raw !== 'string') return Result.fail(new InvalidListingReportDetails(null));
  const length = [...raw].length;
  if (length > LISTING_REPORT_DETAILS_MAX) return Result.fail(new InvalidListingReportDetails(length));
  return Result.ok(length === 0 ? null : raw);
}
