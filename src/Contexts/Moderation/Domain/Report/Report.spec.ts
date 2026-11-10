import { Report } from '@Contexts/Moderation/Domain/Report/Report';

const input = {
  id: '3b241101-e2bb-4255-8caf-4136c566a962',
  messageId: 'm1',
  conversationId: 'c1',
  senderId: 's1',
  reporterId: 'r1',
  reason: 'A scam',
  reportedAt: '2026-11-10T10:00:00.000Z',
};

describe('Report', () => {
  it('opens on the id it was born with, open, and records that it was made', () => {
    const report = Report.create(input);
    if (report.isFailure()) throw report.error;
    expect(report.data.toSnapshot()).toMatchObject({ ...input, status: 'OPEN', version: 0 });
    expect(report.data.pullDomainEvents().map(e => e.constructor.name)).toEqual(['ReportMadeEvent']);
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
    const report = Report.create(input);
    if (report.isFailure()) throw report.error;
    const rebuilt = Report.fromSnapshot(report.data.toSnapshot());
    expect(rebuilt.toSnapshot()).toEqual(report.data.toSnapshot());
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });

  it('throws on a corrupted snapshot', () => {
    expect(() => Report.fromSnapshot({ ...input, status: 'OPEN', version: 1, reason: '' })).toThrow();
  });
});
