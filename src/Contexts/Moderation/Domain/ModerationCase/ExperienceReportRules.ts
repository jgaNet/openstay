import { IResult, Result } from '@Architecture/Domain';

import { LISTING_REPORT_DETAILS_MAX, LISTING_REPORT_REASONS } from './ListingReportRules';
import { InvalidExperienceReportDetails, InvalidExperienceReportReason } from './ModerationCaseExceptions';

/** Why an experience is reported: one of the reasons a listing is reported for (the experience-catalog storm: as a listing is). */
export const EXPERIENCE_REPORT_REASONS = LISTING_REPORT_REASONS;
export type ExperienceReportReason = (typeof EXPERIENCE_REPORT_REASONS)[number];

/** A reason is one of the list; anything else is refused by name. */
export function checkExperienceReportReason(raw: unknown): IResult<ExperienceReportReason> {
  if (typeof raw !== 'string' || !(EXPERIENCE_REPORT_REASONS as readonly string[]).includes(raw)) {
    return Result.fail(new InvalidExperienceReportReason(typeof raw === 'string' ? raw : null));
  }
  return Result.ok(raw as ExperienceReportReason);
}

/** The details, if any, as a listing report's: none, or an empty text, is kept as `null`; more than 1,000 characters is refused. */
export function checkExperienceReportDetails(raw: unknown): IResult<string | null> {
  if (raw === undefined || raw === null) return Result.ok(null);
  if (typeof raw !== 'string') return Result.fail(new InvalidExperienceReportDetails(null));
  const length = [...raw].length;
  if (length > LISTING_REPORT_DETAILS_MAX) return Result.fail(new InvalidExperienceReportDetails(length));
  return Result.ok(length === 0 ? null : raw);
}
