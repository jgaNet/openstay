import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ReportInput, ReportSnapshot } from './DTOs';
import { ReportMadeEvent } from './ReportEvents';
import { InvalidReportReason } from './ReportExceptions';

const MAX_REASON = 500;

/**
 * A message reported by someone on the other side of its conversation, kept open for the administrators with the message, the
 * reporter, the reason and when it was made. Its id is the one Messaging born when the message was reported: the client that was
 * answered that id finds the report by it here.
 */
export class Report extends AggregateRoot {
  readonly #data: Omit<ReportSnapshot, 'id' | 'version'>;

  private constructor(id: Id, data: Omit<ReportSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#data = data;
  }

  /** Opens a report on the id it was born with; the reason is checked again here, it is this context's rule too. */
  static create(input: ReportInput): IResult<Report> {
    const { id, ...rest } = input;
    if (rest.reason.length < 1 || rest.reason.length > MAX_REASON) {
      return Result.fail(new InvalidReportReason(rest.reason.length));
    }
    const report = new Report(new Id(id), { ...rest, status: 'OPEN' }, 0);
    report.record(ReportMadeEvent.set({ reportId: id, messageId: rest.messageId, reporterId: rest.reporterId }));
    return Result.ok(report);
  }

  /** Rebuilds a report from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ReportSnapshot): Report {
    const { id, version, ...data } = snapshot;
    if (data.status !== 'OPEN' || data.reason.length < 1 || data.reason.length > MAX_REASON) {
      throw new Error(`Corrupted report ${id}`);
    }
    return new Report(new Id(id), data, version);
  }

  toSnapshot(): ReportSnapshot {
    return { id: this._id.value, ...this.#data, version: this.version };
  }
}
