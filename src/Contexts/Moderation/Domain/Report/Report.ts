import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ReportData, ReportInput, ReportSnapshot } from './DTOs';
import { ReportMadeEvent } from './ReportEvents';
import { InvalidReportReason } from './ReportExceptions';

const MAX_REASON = 500;

/**
 * Something reported for the administrators: a message of a conversation, or a published review, with the reporter, the reason and
 * when it was made. Its id is the one the reporting context born when the report was made: the client that was answered that id
 * finds the report by it here.
 */
export class Report extends AggregateRoot {
  readonly #data: ReportData;

  private constructor(id: Id, data: ReportData, version: number) {
    super(id, version);
    this.#data = data;
  }

  /** Opens a report on the id it was born with; the reason is checked again here, it is this context's rule too. */
  static create(input: ReportInput): IResult<Report> {
    const { id, ...data } = input;
    if (data.reason.length < 1 || data.reason.length > MAX_REASON) {
      return Result.fail(new InvalidReportReason(data.reason.length));
    }
    const report = new Report(new Id(id), { ...data, status: 'OPEN' } as ReportData, 0);
    report.record(ReportMadeEvent.set({ reportId: id, kind: data.kind, reporterId: data.reporterId }));
    return Result.ok(report);
  }

  /** Rebuilds a report from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: ReportSnapshot): Report {
    const { id, version, ...data } = snapshot;
    if (data.status !== 'OPEN' || data.reason.length < 1 || data.reason.length > MAX_REASON) {
      throw new Error(`Corrupted report ${id}`);
    }
    return new Report(new Id(id), data as ReportData, version);
  }

  toSnapshot(): ReportSnapshot {
    return { id: this._id.value, ...this.#data, version: this.version };
  }
}
