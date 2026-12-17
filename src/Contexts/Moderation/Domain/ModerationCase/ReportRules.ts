import { IResult, Result } from '@Architecture/Domain';

import { InvalidAppealReason, InvalidClosingNote, InvalidReportReason } from './ModerationCaseExceptions';

/** The note that closes a report is 1 to 500 characters, counted as written. */
export const CLOSING_NOTE_MAX = 500;

/** A reason of a message or a review report is 1 to 500 characters. */
export const REPORT_REASON_MAX = 500;

/** A reason of a message or a review report: 1 to 500 characters, or refused by its length. */
export function checkReportReason(raw: string): IResult<string> {
  const length = [...raw].length;
  if (length < 1 || length > REPORT_REASON_MAX) return Result.fail(new InvalidReportReason(length));
  return Result.ok(raw);
}

/** The note of a closing: 1 to 500 characters, or refused by its length. */
export function checkClosingNote(raw: unknown): IResult<string> {
  const length = typeof raw === 'string' ? [...raw].length : 0;
  if (typeof raw !== 'string' || length < 1 || length > CLOSING_NOTE_MAX) {
    return Result.fail(new InvalidClosingNote(typeof raw === 'string' ? length : null));
  }
  return Result.ok(raw);
}

/** The reason of an appeal is 1 to 2,000 characters, counted as written (ADR 154). */
export const APPEAL_REASON_MAX = 2000;

/** How long the owner of an upheld subject has to appeal the decision: six months (ADR 154, DSA art. 20). */
export const APPEAL_MONTHS = 6;

/** The reason of an appeal: 1 to 2,000 characters, or refused by its length. */
export function checkAppealReason(raw: unknown): IResult<string> {
  const length = typeof raw === 'string' ? [...raw.trim()].length : 0;
  if (typeof raw !== 'string' || length < 1 || [...raw].length > APPEAL_REASON_MAX) {
    return Result.fail(new InvalidAppealReason(typeof raw === 'string' ? [...raw].length : null));
  }
  return Result.ok(raw);
}

/** The last instant a decision taken at `decidedAt` can be appealed: six calendar months later. */
export function appealDeadline(decidedAt: Date): Date {
  const until = new Date(decidedAt.getTime());
  until.setUTCMonth(until.getUTCMonth() + APPEAL_MONTHS);
  return until;
}
