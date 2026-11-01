import { BookingHistoryEntry, historyShownAt } from '@Contexts/Booking/Application/ReadModel/BookingHistoryEntry';

const REQUESTED: BookingHistoryEntry = { status: 'requested', by: 'tomas', at: '2026-12-01T10:00:00.000Z' };
const EXPIRES = '2026-12-08T10:00:00.000Z';

describe('historyShownAt (ADR 8, ADR 10)', () => {
  it('shows a request whose time is up as expired, at the moment it ran out, before the sweep has recorded it', () => {
    expect(
      historyShownAt([REQUESTED], { status: 'requested', expiresAt: EXPIRES }, '2026-12-09T00:00:00.000Z'),
    ).toEqual([REQUESTED, { status: 'expired', by: null, at: EXPIRES }]);
  });

  it('shows a request not yet due as it was stored', () => {
    expect(
      historyShownAt([REQUESTED], { status: 'requested', expiresAt: EXPIRES }, '2026-12-07T00:00:00.000Z'),
    ).toEqual([REQUESTED]);
  });

  it('shows nothing more once the sweep has recorded the expiry', () => {
    const recorded = [REQUESTED, { status: 'expired' as const, by: null, at: EXPIRES }];
    expect(historyShownAt(recorded, { status: 'expired', expiresAt: null }, '2026-12-10T00:00:00.000Z')).toEqual(
      recorded,
    );
  });

  it('shows a decided booking as it was stored', () => {
    const history = [REQUESTED, { status: 'confirmed' as const, by: 'ines', at: '2026-12-02T10:00:00.000Z' }];
    expect(historyShownAt(history, { status: 'confirmed', expiresAt: null }, '2026-12-10T00:00:00.000Z')).toEqual(
      history,
    );
  });
});
