/** Closes a report: the report asked for, and the note saying why. */
export interface CloseReportPayload {
  reportId: string;
  note: string;
}
