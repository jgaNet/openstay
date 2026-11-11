import { IResult } from '@Architecture/Domain';

import { ModerationCase } from './ModerationCase';

const at = new Date('2026-11-10T10:00:00.000Z');
const stranger = { canSee: true, isHost: false, isMember: false };

const refusalOf = (result: IResult<unknown>): string => {
  if (!result.isFailure()) throw new Error('expected a refusal');
  return result.error.type;
};

const report = (
  moderationCase: ModerationCase,
  overrides: Partial<Parameters<ModerationCase['reportListing']>[0]> = {},
) => moderationCase.reportListing({ reporterId: 'r1', reason: 'scam', at, reporter: stranger, ...overrides });

describe('ModerationCase', () => {
  it('keeps an open report of the listing, with its id, and records that it was made', () => {
    const moderationCase = ModerationCase.create('l1');
    const result = report(moderationCase, { details: 'Asked for a deposit by email' });
    if (result.isFailure()) throw result.error;

    expect(moderationCase.toSnapshot()).toMatchObject({
      listingId: 'l1',
      version: 0,
      reports: [
        {
          id: result.data,
          reporterId: 'r1',
          reason: 'scam',
          details: 'Asked for a deposit by email',
          reportedAt: at.toISOString(),
          status: 'OPEN',
        },
      ],
    });
    const events = moderationCase.pullDomainEvents();
    expect(events.map(e => e.constructor.name)).toEqual(['ReportMadeEvent']);
    expect(events[0].payload).toMatchObject({ reportId: result.data, kind: 'listing', reporterId: 'r1' });
  });

  it('refuses a listing the caller cannot see as not found, and records nothing', () => {
    const moderationCase = ModerationCase.create('l1');
    expect(refusalOf(report(moderationCase, { reporter: { ...stranger, canSee: false } }))).toBe('NotFound');
    expect(moderationCase.pullDomainEvents()).toEqual([]);
  });

  it('refuses the host and a member of the organisation the listing is in', () => {
    const moderationCase = ModerationCase.create('l1');
    expect(refusalOf(report(moderationCase, { reporter: { ...stranger, isHost: true } }))).toBe(
      'CannotReportThisListing',
    );
    expect(refusalOf(report(moderationCase, { reporter: { ...stranger, isMember: true } }))).toBe(
      'CannotReportThisListing',
    );
    expect(moderationCase.toSnapshot().reports).toEqual([]);
  });

  it('refuses a reason outside the list, by its name', () => {
    expect(refusalOf(report(ModerationCase.create('l1'), { reason: 'spam' }))).toBe('InvalidListingReportReason');
    expect(refusalOf(report(ModerationCase.create('l1'), { reason: '' }))).toBe('InvalidListingReportReason');
  });

  it('keeps details of up to 1,000 characters, and an empty text as none, and refuses more', () => {
    const kept = report(ModerationCase.create('l1'), { details: 'a'.repeat(1000) });
    expect(kept.isFailure()).toBe(false);

    const none = ModerationCase.create('l1');
    report(none, { details: '' });
    expect(none.toSnapshot().reports[0].details).toBeNull();

    expect(refusalOf(report(ModerationCase.create('l1'), { details: 'a'.repeat(1001) }))).toBe(
      'InvalidListingReportDetails',
    );
  });

  it('refuses a second open report by the same account, and keeps one by each other account', () => {
    const moderationCase = ModerationCase.create('l1');
    expect(report(moderationCase).isFailure()).toBe(false);
    expect(refusalOf(report(moderationCase))).toBe('ListingAlreadyReported');
    expect(report(moderationCase, { reporterId: 'r2' }).isFailure()).toBe(false);
    expect(moderationCase.toSnapshot().reports.map(each => each.reporterId)).toEqual(['r1', 'r2']);
  });

  it('rebuilds from storage without recording anything, and refuses corrupted data', () => {
    const snapshot = {
      id: '3b241101-e2bb-4255-8caf-4136c566a962',
      version: 2,
      listingId: 'l1',
      reports: [
        {
          id: 'x1',
          reporterId: 'r1',
          reason: 'unsafe' as const,
          details: null,
          reportedAt: at.toISOString(),
          status: 'OPEN' as const,
        },
      ],
    };
    const rebuilt = ModerationCase.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);

    expect(() =>
      ModerationCase.fromSnapshot({ ...snapshot, reports: [{ ...snapshot.reports[0], status: 'CLOSED' as never }] }),
    ).toThrow('Corrupted moderation case');
  });
});
