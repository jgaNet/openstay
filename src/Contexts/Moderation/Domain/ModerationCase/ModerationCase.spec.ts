import { IResult } from '@Architecture/Domain';

import { ModerationCase } from './ModerationCase';

const at = new Date('2026-11-10T10:00:00.000Z');
const later = new Date('2026-11-11T09:00:00.000Z');
const stranger = { canSee: true, isHost: false, isMember: false };
const listing = (subjectId = 'l1') => ModerationCase.open({ kind: 'listing', subjectId });

const refusalOf = (result: IResult<unknown>): string => {
  if (!result.isFailure()) throw new Error('expected a refusal');
  return result.error.type;
};

const report = (
  moderationCase: ModerationCase,
  overrides: Partial<Parameters<ModerationCase['reportListing']>[0]> = {},
) => moderationCase.reportListing({ reporterId: 'r1', reason: 'scam', at, reporter: stranger, ...overrides });

const receive = (moderationCase: ModerationCase, overrides: Partial<{ id: string; reason: string }> = {}) =>
  moderationCase.receive({
    id: 'rep-1',
    reporterId: 'r1',
    reason: 'Rude',
    reportedAt: at.toISOString(),
    ...overrides,
  });

const close = (
  moderationCase: ModerationCase,
  overrides: Partial<Parameters<ModerationCase['dismiss']>[0]> & { decision?: 'DISMISSED' | 'UPHELD' } = {},
) => {
  const { decision = 'DISMISSED', ...input } = overrides;
  const closing = { reportId: 'rep-1', note: 'Nothing wrong', by: 'admin', at: later, ...input };
  return decision === 'UPHELD' ? moderationCase.uphold(closing) : moderationCase.dismiss(closing);
};

describe('ModerationCase: listings', () => {
  it('keeps an open report of the listing, with its id, and records that it was made', () => {
    const moderationCase = listing();
    const result = report(moderationCase, { details: 'Asked for a deposit by email' });
    if (result.isFailure()) throw result.error;

    expect(moderationCase.toSnapshot()).toMatchObject({
      kind: 'listing',
      subjectId: 'l1',
      version: 0,
      reports: [
        {
          id: result.data,
          reporterId: 'r1',
          reason: 'scam',
          details: 'Asked for a deposit by email',
          reportedAt: at.toISOString(),
          status: 'OPEN',
          note: null,
          closedBy: null,
          closedAt: null,
        },
      ],
    });
    const events = moderationCase.pullDomainEvents();
    expect(events.map(e => e.constructor.name)).toEqual(['ReportMadeEvent']);
    expect(events[0].payload).toMatchObject({ reportId: result.data, kind: 'listing', reporterId: 'r1' });
  });

  it('refuses a listing the caller cannot see as not found, and records nothing', () => {
    const moderationCase = listing();
    expect(refusalOf(report(moderationCase, { reporter: { ...stranger, canSee: false } }))).toBe('NotFound');
    expect(moderationCase.pullDomainEvents()).toEqual([]);
  });

  it('refuses the host and a member of the organisation the listing is in', () => {
    const moderationCase = listing();
    expect(refusalOf(report(moderationCase, { reporter: { ...stranger, isHost: true } }))).toBe(
      'CannotReportThisListing',
    );
    expect(refusalOf(report(moderationCase, { reporter: { ...stranger, isMember: true } }))).toBe(
      'CannotReportThisListing',
    );
    expect(moderationCase.toSnapshot().reports).toEqual([]);
  });

  it('refuses a reason outside the list, by its name', () => {
    expect(refusalOf(report(listing(), { reason: 'spam' }))).toBe('InvalidListingReportReason');
    expect(refusalOf(report(listing(), { reason: '' }))).toBe('InvalidListingReportReason');
  });

  it('keeps details of up to 1,000 characters, an empty text as none, and refuses more', () => {
    expect(report(listing(), { details: 'a'.repeat(1000) }).isFailure()).toBe(false);

    const none = listing();
    report(none, { details: '' });
    expect(none.toSnapshot().reports[0].details).toBeNull();

    expect(refusalOf(report(listing(), { details: 'a'.repeat(1001) }))).toBe('InvalidListingReportDetails');
  });

  it('refuses a second open report by the same account, and keeps one by each other account', () => {
    const moderationCase = listing();
    expect(report(moderationCase).isFailure()).toBe(false);
    expect(refusalOf(report(moderationCase))).toBe('ListingAlreadyReported');
    expect(report(moderationCase, { reporterId: 'r2' }).isFailure()).toBe(false);
    expect(moderationCase.toSnapshot().reports.map(each => each.reporterId)).toEqual(['r1', 'r2']);
  });
});

const shown = { isShown: true, isOrganiser: false };
const experience = (subjectId = 'e1') => ModerationCase.open({ kind: 'experience', subjectId });
const reportOf = (
  moderationCase: ModerationCase,
  overrides: Partial<Parameters<ModerationCase['reportExperience']>[0]> = {},
) => moderationCase.reportExperience({ reporterId: 'r1', reason: 'scam', at, reporter: shown, ...overrides });

describe('ModerationCase: experiences (the experience-catalog storm)', () => {
  it('keeps an open report of the experience, with its id, and records that it was made, of kind experience', () => {
    const moderationCase = experience();
    const result = reportOf(moderationCase, { details: 'Asked for cash on the day' });
    if (result.isFailure()) throw result.error;

    expect(moderationCase.toSnapshot()).toMatchObject({
      kind: 'experience',
      subjectId: 'e1',
      reports: [
        { id: result.data, reporterId: 'r1', reason: 'scam', details: 'Asked for cash on the day', status: 'OPEN' },
      ],
    });
    const events = moderationCase.pullDomainEvents();
    expect(events.map(e => e.constructor.name)).toEqual(['ReportMadeEvent']);
    expect(events[0].payload).toMatchObject({ reportId: result.data, kind: 'experience', reporterId: 'r1' });
  });

  it('refuses its organiser side by name, and one not shown to anyone as not found, recording nothing', () => {
    const moderationCase = experience();
    expect(refusalOf(reportOf(moderationCase, { reporter: { isShown: true, isOrganiser: true } }))).toBe(
      'CannotReportThisExperience',
    );
    expect(refusalOf(reportOf(moderationCase, { reporter: { isShown: false, isOrganiser: true } }))).toBe(
      'CannotReportThisExperience',
    );
    expect(refusalOf(reportOf(moderationCase, { reporter: { isShown: false, isOrganiser: false } }))).toBe('NotFound');
    expect(moderationCase.pullDomainEvents()).toEqual([]);
  });

  it('refuses a reason outside the list and details over 1,000 characters, by their names', () => {
    expect(refusalOf(reportOf(experience(), { reason: 'boring' }))).toBe('InvalidExperienceReportReason');
    expect(refusalOf(reportOf(experience(), { details: 'x'.repeat(1001) }))).toBe('InvalidExperienceReportDetails');
    expect(reportOf(experience(), { details: 'x'.repeat(1000) }).isSuccess()).toBe(true);
  });

  it('refuses a second open report by the same account (ExperienceAlreadyReported), and keeps one by each other account', () => {
    const moderationCase = experience();
    expect(reportOf(moderationCase).isSuccess()).toBe(true);
    expect(refusalOf(reportOf(moderationCase))).toBe('ExperienceAlreadyReported');
    expect(reportOf(moderationCase, { reporterId: 'r2' }).isSuccess()).toBe(true);
  });

  it('upholds an experience report with its kind, for the consumers to act on', () => {
    const moderationCase = experience();
    const made = reportOf(moderationCase);
    moderationCase.pullDomainEvents();
    expect(moderationCase.uphold({ reportId: made.data!, note: 'A scam', by: 'admin', at: later }).isSuccess()).toBe(
      true,
    );
    expect(moderationCase.pullDomainEvents()[0].payload).toMatchObject({ kind: 'experience', subjectId: 'e1' });
  });
});

describe('ModerationCase: messages and reviews', () => {
  it('keeps a report on the id it was born with, open, and records that it was made', () => {
    const moderationCase = ModerationCase.open({ kind: 'message', subjectId: 'm1' });
    expect(receive(moderationCase).data).toBe('rep-1');

    expect(moderationCase.toSnapshot().reports).toMatchObject([
      { id: 'rep-1', reporterId: 'r1', reason: 'Rude', details: null, status: 'OPEN' },
    ]);
    expect(moderationCase.pullDomainEvents()[0].payload).toMatchObject({ reportId: 'rep-1', kind: 'message' });
  });

  it('keeps a report the case holds already once, and records nothing the second time', () => {
    const moderationCase = ModerationCase.open({ kind: 'review', subjectId: 'v1' });
    receive(moderationCase);
    moderationCase.pullDomainEvents();
    expect(receive(moderationCase).isFailure()).toBe(false);
    expect(moderationCase.toSnapshot().reports).toHaveLength(1);
    expect(moderationCase.pullDomainEvents()).toEqual([]);
  });

  it('refuses a reason of 0 or more than 500 characters', () => {
    expect(refusalOf(receive(ModerationCase.open({ kind: 'message', subjectId: 'm1' }), { reason: '' }))).toBe(
      'InvalidReportReason',
    );
    expect(
      refusalOf(receive(ModerationCase.open({ kind: 'message', subjectId: 'm1' }), { reason: 'a'.repeat(501) })),
    ).toBe('InvalidReportReason');
  });
});

describe('ModerationCase: closing', () => {
  const two = () => {
    const moderationCase = ModerationCase.open({ kind: 'listing', subjectId: 'l1' });
    const first = report(moderationCase);
    const second = report(moderationCase, { reporterId: 'r2', reason: 'offensive' });
    if (first.isFailure() || second.isFailure()) throw new Error('setup');
    moderationCase.pullDomainEvents();
    return { moderationCase, first: first.data, second: second.data };
  };

  it('closes the report asked for, and every other open report of its subject, with the same note', () => {
    const { moderationCase, first, second } = two();
    const closed = close(moderationCase, { reportId: first, note: 'Checked' });
    if (closed.isFailure()) throw closed.error;

    expect(closed.data.sort()).toEqual([first, second].sort());
    expect(moderationCase.toSnapshot().reports).toEqual([
      expect.objectContaining({
        id: first,
        status: 'DISMISSED',
        note: 'Checked',
        closedBy: 'admin',
        closedAt: later.toISOString(),
      }),
      expect.objectContaining({
        id: second,
        status: 'DISMISSED',
        note: 'Checked',
        closedBy: 'admin',
        closedAt: later.toISOString(),
      }),
    ]);
    const events = moderationCase.pullDomainEvents();
    expect(events.map(e => e.constructor.name)).toEqual(['ReportDismissedEvent']);
    expect(events[0].payload).toMatchObject({ kind: 'listing', subjectId: 'l1', closedBy: 'admin' });
  });

  it('records the note and the time of a dismissal, for the audit log, once for every report it closed', () => {
    const { moderationCase, first } = two();
    close(moderationCase, { reportId: first, note: 'Checked' });
    const [event] = moderationCase.pullDomainEvents();
    expect(event.payload).toMatchObject({ note: 'Checked', at: later.toISOString(), closedBy: 'admin' });
    expect((event.payload as { reportIds: string[] }).reportIds).toHaveLength(2);
  });

  it('records the note and the time of an uphold, for the audit log', () => {
    const { moderationCase, first } = two();
    close(moderationCase, { reportId: first, decision: 'UPHELD', note: 'Removed' });
    const [event] = moderationCase.pullDomainEvents();
    expect(event.payload).toMatchObject({ note: 'Removed', at: later.toISOString(), closedBy: 'admin' });
  });

  it('upholds with the status upheld and records ReportUpheld', () => {
    const { moderationCase, first } = two();
    close(moderationCase, { reportId: first, decision: 'UPHELD' });
    expect(moderationCase.toSnapshot().reports.map(each => each.status)).toEqual(['UPHELD', 'UPHELD']);
    expect(moderationCase.pullDomainEvents().map(e => e.constructor.name)).toEqual(['ReportUpheldEvent']);
  });

  it('refuses a report closed already, by name, and records nothing', () => {
    const { moderationCase, first } = two();
    close(moderationCase, { reportId: first });
    moderationCase.pullDomainEvents();
    expect(refusalOf(close(moderationCase, { reportId: first, decision: 'UPHELD' }))).toBe('ReportAlreadyClosed');
    expect(moderationCase.pullDomainEvents()).toEqual([]);
  });

  it('refuses a note of 0 or more than 500 characters', () => {
    const { moderationCase, first } = two();
    expect(refusalOf(close(moderationCase, { reportId: first, note: '' }))).toBe('InvalidClosingNote');
    expect(refusalOf(close(moderationCase, { reportId: first, note: 'a'.repeat(501) }))).toBe('InvalidClosingNote');
    expect(moderationCase.toSnapshot().reports.every(each => each.status === 'OPEN')).toBe(true);
  });

  it('a report made after the subject was closed is open again, and closing it closes only it', () => {
    const { moderationCase, first } = two();
    close(moderationCase, { reportId: first });
    const again = report(moderationCase, { reporterId: 'r3' });
    if (again.isFailure()) throw again.error;

    expect(moderationCase.toSnapshot().reports.at(-1)).toMatchObject({ id: again.data, status: 'OPEN', note: null });
    const closed = close(moderationCase, { reportId: again.data });
    if (closed.isFailure()) throw closed.error;
    expect(closed.data).toEqual([again.data]);
  });

  it('a report the case does not hold is not found', () => {
    const { moderationCase } = two();
    expect(refusalOf(close(moderationCase, { reportId: 'nope' }))).toBe('NotFound');
  });
});

describe('ModerationCase: storage', () => {
  it('rebuilds from storage without recording anything, and refuses corrupted data', () => {
    const snapshot = {
      id: '3b241101-e2bb-4255-8caf-4136c566a962',
      version: 2,
      kind: 'listing' as const,
      subjectId: 'l1',
      reports: [
        {
          id: 'x1',
          reporterId: 'r1',
          reason: 'unsafe',
          details: null,
          reportedAt: at.toISOString(),
          status: 'OPEN' as const,
          note: null,
          closedBy: null,
          closedAt: null,
        },
        {
          id: 'x2',
          reporterId: 'r2',
          reason: 'scam',
          details: null,
          reportedAt: at.toISOString(),
          status: 'UPHELD' as const,
          note: 'Checked',
          closedBy: 'admin',
          closedAt: later.toISOString(),
        },
      ],
    };
    const rebuilt = ModerationCase.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);

    expect(() =>
      ModerationCase.fromSnapshot({ ...snapshot, reports: [{ ...snapshot.reports[0], status: 'CLOSED' as never }] }),
    ).toThrow('Corrupted moderation case');
    expect(() =>
      ModerationCase.fromSnapshot({ ...snapshot, reports: [{ ...snapshot.reports[1], closedAt: null }] }),
    ).toThrow('Corrupted moderation case');
  });
});
