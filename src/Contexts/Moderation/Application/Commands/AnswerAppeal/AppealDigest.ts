import { IModerationCaseRepository } from '@Contexts/Moderation/Domain/ModerationCase/Ports/IModerationCaseRepository';
import { digestOfAppeal } from '@Contexts/Moderation/Domain/ModerationCase/ReportDigest';

/**
 * The digest of the appeal of the decision that closed the report, as it is now (ADR 117): the one the administrators' read of the
 * appeals answers. Empty when the report has no appeal, so that no approval matches it.
 */
export async function appealDigestOf(cases: IModerationCaseRepository, reportId: string): Promise<string> {
  const snapshot = (await cases.findByReport(reportId))?.toSnapshot();
  const report = snapshot?.reports.find(each => each.id === reportId);
  if (!snapshot || !report) return '';
  const appealed = snapshot.reports.find(
    each => each.appeal && each.closedAt === report.closedAt && each.closedBy === report.closedBy,
  );
  if (!appealed?.appeal) return '';
  return digestOfAppeal({
    reportId: appealed.id,
    kind: snapshot.kind,
    subjectId: snapshot.subjectId,
    reason: appealed.appeal.reason,
    status: appealed.appeal.status,
  });
}
