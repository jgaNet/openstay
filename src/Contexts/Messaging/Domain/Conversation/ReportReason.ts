import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidReportReason } from './ConversationExceptions';

/** Why a message is reported: 1 to 500 characters, as written. */
export class ReportReason extends ValueObject<string> {
  static readonly MAX = 500;

  static create(raw: unknown): IResult<ReportReason> {
    if (typeof raw !== 'string') return Result.fail(new InvalidReportReason(null));
    const length = [...raw].length;
    if (length < 1 || length > ReportReason.MAX) return Result.fail(new InvalidReportReason(length));
    return Result.ok(new ReportReason(raw));
  }

  protected equalsValue(a: string, b: string): boolean {
    return a === b;
  }
}
