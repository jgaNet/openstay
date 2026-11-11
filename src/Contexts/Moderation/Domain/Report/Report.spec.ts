import { Report } from '@Contexts/Moderation/Domain/Report/Report';

const input = {
  id: '3b241101-e2bb-4255-8caf-4136c566a962',
  kind: 'message' as const,
  messageId: 'm1',
  conversationId: 'c1',
  senderId: 's1',
  reporterId: 'r1',
  reason: 'A scam',
  reportedAt: '2026-11-10T10:00:00.000Z',
};

const reviewInput = {
  id: '6f0c2d1e-7a52-4c1e-9b8f-2a1d3e4f5a6b',
  kind: 'review' as const,
  reviewId: 'v1',
  reviewKind: 'guest' as const,
  bookingId: 'b1',
  authorId: 'a1',
  reporterId: 'r2',
  reason: 'Not a review',
  reportedAt: '2026-11-10T11:00:00.000Z',
};

describe('Report', () => {
  it('opens on the id it was born with, open, and records that it was made', () => {
    const report = Report.create(input);
    if (report.isFailure()) throw report.error;
    expect(report.data.toSnapshot()).toMatchObject({ ...input, status: 'OPEN', version: 0 });
    expect(report.data.pullDomainEvents().map(e => e.constructor.name)).toEqual(['ReportMadeEvent']);
  });

  it('opens a report of a published review on the id Reviews born, of its kind', () => {
    const report = Report.create(reviewInput);
    if (report.isFailure()) throw report.error;
    expect(report.data.toSnapshot()).toMatchObject({ ...reviewInput, status: 'OPEN', version: 0 });
    expect(report.data.pullDomainEvents()[0].payload).toMatchObject({ kind: 'review', reporterId: 'r2' });
  });

  it.each(['', 'x'.repeat(501)])('refuses a reason of the wrong length (%#)', reason => {
    const report = Report.create({ ...input, reason });
    expect(report.isFailure() && report.error.type).toBe('InvalidReportReason');
  });

  it('accepts 1 and 500 characters', () => {
    expect(Report.create({ ...input, reason: 'x' }).isSuccess()).toBe(true);
    expect(Report.create({ ...input, reason: 'x'.repeat(500) }).isSuccess()).toBe(true);
  });

  it('round-trips through its snapshot and records nothing', () => {
    for (const each of [input, reviewInput]) {
      const report = Report.create(each);
      if (report.isFailure()) throw report.error;
      const rebuilt = Report.fromSnapshot(report.data.toSnapshot());
      expect(rebuilt.toSnapshot()).toEqual(report.data.toSnapshot());
      expect(rebuilt.pullDomainEvents()).toEqual([]);
    }
  });

  it('throws on a corrupted snapshot', () => {
    expect(() => Report.fromSnapshot({ ...input, status: 'OPEN', version: 1, reason: '' })).toThrow();
  });
});
