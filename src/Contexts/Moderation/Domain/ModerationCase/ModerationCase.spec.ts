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
) =>
  moderationCase.reportListing({
    reporterId: 'r1',
    ownerId: 'host',
    reason: 'scam',
    at,
    reporter: stranger,
    ...overrides,
  });

const receive = (moderationCase: ModerationCase, overrides: Partial<{ id: string; reason: string }> = {}) =>
  moderationCase.receive({
    id: 'rep-1',
    reporterId: 'r1',
    ownerId: 'author',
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
) =>
  moderationCase.reportExperience({
    reporterId: 'r1',
    ownerId: 'organiser',
    reason: 'scam',
    at,
    reporter: shown,
    ...overrides,
  });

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

  it('keeps the account that drafted the experience as its owner, who appeals an upheld decision as a listing’s host does (ADR 154)', () => {
    const moderationCase = experience();
    const made = reportOf(moderationCase);
    if (made.isFailure()) throw made.error;
    expect(moderationCase.ownerId).toBe('organiser');
    moderationCase.uphold({ reportId: made.data, note: 'A scam', by: 'admin', at: later });
    moderationCase.pullDomainEvents();

    expect(refusalOf(moderationCase.appeal({ reportId: made.data, by: 'r1', reason: 'Mine', at: later }))).toBe(
      'NotTheOwner',
    );
    const appealed = moderationCase.appeal({ reportId: made.data, by: 'organiser', reason: 'It is real', at: later });
    if (appealed.isFailure()) throw appealed.error;
    moderationCase.pullDomainEvents();

    const reversed = moderationCase.reverseAppeal({
      reportId: made.data,
      note: 'Checked again',
      by: 'admin-2',
      at: later,
    });
    if (reversed.isFailure()) throw reversed.error;
    const [event] = moderationCase.pullDomainEvents();
    expect(event.constructor.name).toBe('AppealReversedEvent');
    expect(event.payload).toMatchObject({
      kind: 'experience',
      subjectId: 'e1',
      ownerId: 'organiser',
      reporterIds: ['r1'],
    });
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
      ownerId: 'host',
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

describe('ModerationCase: the people a decision concerns, and the appeal (ADR 154)', () => {
  const sixMonthsLater = new Date('2027-05-11T09:00:00.000Z');

  /** A message's case with two reports, upheld together by `admin`. */
  const upheld = () => {
    const moderationCase = ModerationCase.open({ kind: 'message', subjectId: 'm1' });
    receive(moderationCase, { id: 'rep-1' });
    moderationCase.receive({
      id: 'rep-2',
      reporterId: 'r2',
      ownerId: 'author',
      reason: 'Spam',
      reportedAt: at.toISOString(),
    });
    const closed = close(moderationCase, { reportId: 'rep-1', decision: 'UPHELD', note: 'Insults' });
    if (closed.isFailure()) throw closed.error;
    moderationCase.pullDomainEvents();
    return moderationCase;
  };

  const appeal = (moderationCase: ModerationCase, overrides: Partial<Parameters<ModerationCase['appeal']>[0]> = {}) =>
    moderationCase.appeal({ reportId: 'rep-1', by: 'author', reason: 'It was a joke', at: later, ...overrides });

  it('keeps the owner the reports name, and tells it with the reporters and the last day to appeal when upheld', () => {
    const moderationCase = ModerationCase.open({ kind: 'message', subjectId: 'm1' });
    receive(moderationCase, { id: 'rep-1' });
    moderationCase.receive({
      id: 'rep-2',
      reporterId: 'r1',
      ownerId: 'author',
      reason: 'Again',
      reportedAt: at.toISOString(),
    });
    expect(moderationCase.ownerId).toBe('author');
    moderationCase.pullDomainEvents();

    close(moderationCase, { reportId: 'rep-1', decision: 'UPHELD', note: 'Insults' });
    const [event] = moderationCase.pullDomainEvents();
    expect(event.payload).toMatchObject({
      reportId: 'rep-1',
      ownerId: 'author',
      reporterIds: ['r1'],
      appealUntil: '2027-05-11T09:00:00.000Z',
    });
  });

  it('a listing report keeps the listing host as the owner; a dismissal has no last day to appeal', () => {
    const moderationCase = listing();
    const made = report(moderationCase);
    if (made.isFailure()) throw made.error;
    expect(moderationCase.toSnapshot().ownerId).toBe('host');
    moderationCase.pullDomainEvents();
    close(moderationCase, { reportId: made.data });
    const [event] = moderationCase.pullDomainEvents();
    expect(event.constructor.name).toBe('ReportDismissedEvent');
    expect(event.payload).toMatchObject({ reportId: made.data, ownerId: 'host', reporterIds: ['r1'] });
  });

  it('a case kept before has no owner: its decision has no last day, and it cannot be appealed', () => {
    const moderationCase = ModerationCase.fromSnapshot({
      id: '3b241101-e2bb-4255-8caf-4136c566a962',
      version: 1,
      kind: 'review',
      subjectId: 'v1',
      ownerId: null,
      reports: [
        {
          id: 'rep-1',
          reporterId: 'r1',
          reason: 'Rude',
          details: null,
          reportedAt: at.toISOString(),
          status: 'OPEN',
          note: null,
          closedBy: null,
          closedAt: null,
        },
      ],
    });
    close(moderationCase, { decision: 'UPHELD' });
    expect(moderationCase.pullDomainEvents()[0].payload).toMatchObject({ ownerId: null, appealUntil: null });
    expect(refusalOf(appeal(moderationCase))).toBe('NotTheOwner');
  });

  it('the owner appeals an upheld decision once, with a reason, and it is recorded', () => {
    const moderationCase = upheld();
    const made = appeal(moderationCase);
    if (made.isFailure()) throw made.error;

    expect(moderationCase.toSnapshot().reports[0].appeal).toEqual({
      reason: 'It was a joke',
      madeAt: later.toISOString(),
      status: 'OPEN',
      note: null,
      answeredBy: null,
      answeredAt: null,
    });
    const [event] = moderationCase.pullDomainEvents();
    expect(event.constructor.name).toBe('ReportAppealedEvent');
    expect(event.payload).toMatchObject({ reportId: 'rep-1', ownerId: 'author', reason: 'It was a joke' });

    expect(refusalOf(appeal(moderationCase))).toBe('AlreadyAppealed');
    expect(refusalOf(appeal(moderationCase, { reportId: 'rep-2' }))).toBe('AlreadyAppealed');
  });

  it('refuses anyone else, a dismissed or undecided report, a reason of the wrong length, and an appeal after six months', () => {
    expect(refusalOf(appeal(upheld(), { by: 'r1' }))).toBe('NotTheOwner');

    const dismissed = ModerationCase.open({ kind: 'message', subjectId: 'm1' });
    receive(dismissed);
    expect(refusalOf(appeal(dismissed))).toBe('DecisionNotUpheld');
    close(dismissed);
    expect(refusalOf(appeal(dismissed))).toBe('DecisionNotUpheld');

    expect(refusalOf(appeal(upheld(), { reason: '' }))).toBe('InvalidAppealReason');
    expect(refusalOf(appeal(upheld(), { reason: 'a'.repeat(2001) }))).toBe('InvalidAppealReason');

    expect(appeal(upheld(), { at: sixMonthsLater }).isSuccess()).toBe(true);
    expect(refusalOf(appeal(upheld(), { at: new Date(sixMonthsLater.getTime() + 1) }))).toBe('AppealPeriodOver');
    expect(refusalOf(appeal(upheld(), { reportId: 'nope' }))).toBe('NotFound');
  });

  const answer = (
    moderationCase: ModerationCase,
    how: 'confirm' | 'reverse',
    overrides: Partial<Parameters<ModerationCase['confirmAppeal']>[0]> = {},
  ) => {
    const input = { reportId: 'rep-1', note: 'Checked again', by: 'admin-2', at: sixMonthsLater, ...overrides };
    return how === 'confirm' ? moderationCase.confirmAppeal(input) : moderationCase.reverseAppeal(input);
  };

  it('another administrator reverses the decision, from any report it closed, and it is told to owner and reporters', () => {
    const moderationCase = upheld();
    appeal(moderationCase);
    moderationCase.pullDomainEvents();

    const reversed = answer(moderationCase, 'reverse', { reportId: 'rep-2' });
    if (reversed.isFailure()) throw reversed.error;
    expect(moderationCase.toSnapshot().reports[0].appeal).toMatchObject({
      status: 'REVERSED',
      note: 'Checked again',
      answeredBy: 'admin-2',
      answeredAt: sixMonthsLater.toISOString(),
    });
    const [event] = moderationCase.pullDomainEvents();
    expect(event.constructor.name).toBe('AppealReversedEvent');
    expect(event.payload).toEqual({
      reportId: 'rep-1',
      kind: 'message',
      subjectId: 'm1',
      ownerId: 'author',
      reporterIds: ['r1', 'r2'],
      answeredBy: 'admin-2',
      note: 'Checked again',
      at: sixMonthsLater.toISOString(),
    });
    expect(refusalOf(answer(moderationCase, 'confirm'))).toBe('NoOpenAppeal');
  });

  it('confirms a decision; refuses the administrator who took it, a decision with no appeal, and a note of the wrong length', () => {
    const moderationCase = upheld();
    expect(refusalOf(answer(moderationCase, 'confirm'))).toBe('NoOpenAppeal');
    appeal(moderationCase);
    moderationCase.pullDomainEvents();

    expect(refusalOf(answer(moderationCase, 'confirm', { by: 'admin' }))).toBe('CannotAnswerOwnDecision');
    expect(refusalOf(answer(moderationCase, 'confirm', { note: '' }))).toBe('InvalidClosingNote');
    expect(moderationCase.pullDomainEvents()).toEqual([]);

    const confirmed = answer(moderationCase, 'confirm');
    if (confirmed.isFailure()) throw confirmed.error;
    expect(moderationCase.pullDomainEvents().map(each => each.constructor.name)).toEqual(['AppealConfirmedEvent']);
    expect(moderationCase.toSnapshot().reports[0].appeal?.status).toBe('CONFIRMED');
  });

  it('rebuilds an appeal from storage, and refuses an appeal on a report that was not upheld', () => {
    const moderationCase = upheld();
    appeal(moderationCase);
    const snapshot = moderationCase.toSnapshot();
    expect(ModerationCase.fromSnapshot(snapshot).toSnapshot()).toEqual(snapshot);
    expect(() =>
      ModerationCase.fromSnapshot({
        ...snapshot,
        reports: snapshot.reports.map(each => ({ ...each, status: 'DISMISSED' as const })),
      }),
    ).toThrow('Corrupted moderation case');
  });
});
