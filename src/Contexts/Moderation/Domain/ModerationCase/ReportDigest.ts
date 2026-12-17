import { createHash } from 'node:crypto';

/**
 * What binds an administrator's approval of a decision on a report (ADR 117): the report, what it is about, its reason and details,
 * and its status. A report closed between the approval and the decision is another digest, and the approval is void (ADR 100).
 */
export interface ReportBindingContent {
  id: string;
  kind: string;
  subjectId: string;
  reason: string;
  details: string | null;
  status: string;
}

/** The digest of a report: a SHA-256, in hex, of its binding content in a fixed order; the status in either case. */
export function digestOfReport(content: ReportBindingContent): string {
  const text = [
    'report',
    content.id,
    content.kind,
    content.subjectId,
    content.reason,
    content.details ?? '',
    content.status.toUpperCase(),
  ].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * What binds an administrator's approval of an answer to an appeal (ADR 117, ADR 154): the report the appeal was made on, what it
 * is about, the appeal's reason and where it stands. An appeal answered between the approval and the answer is another digest.
 */
export interface AppealBindingContent {
  reportId: string;
  kind: string;
  subjectId: string;
  reason: string;
  status: string;
}

/** The digest of an appeal: a SHA-256, in hex, of its binding content in a fixed order. */
export function digestOfAppeal(content: AppealBindingContent): string {
  const text = [
    'appeal',
    content.reportId,
    content.kind,
    content.subjectId,
    content.reason,
    content.status.toUpperCase(),
  ].join('\n');
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
