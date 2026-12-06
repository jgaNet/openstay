import { digestOfReport } from './ReportDigest';

describe('the digest an approval of a decision on a report binds (ADR 117)', () => {
  const report = {
    id: 'report-1',
    kind: 'listing',
    subjectId: 'listing-1',
    reason: 'scam',
    details: null,
    status: 'open',
  };

  it('is the same whether the status is read from the queue or kept on the case', () => {
    expect(digestOfReport(report)).toMatch(/^[0-9a-f]{64}$/);
    expect(digestOfReport({ ...report, status: 'OPEN' })).toBe(digestOfReport(report));
  });

  it('is another digest once the report is closed, or for another report or subject', () => {
    const digest = digestOfReport(report);
    expect(digestOfReport({ ...report, status: 'DISMISSED' })).not.toBe(digest);
    expect(digestOfReport({ ...report, id: 'report-2' })).not.toBe(digest);
    expect(digestOfReport({ ...report, subjectId: 'listing-2' })).not.toBe(digest);
    expect(digestOfReport({ ...report, details: 'More' })).not.toBe(digest);
  });
});
