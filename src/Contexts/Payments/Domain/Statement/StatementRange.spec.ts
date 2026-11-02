import { StatementRange } from '@Contexts/Payments/Domain/Statement/StatementRange';
import { StatementDateInvalid, StatementRangeHasNoDay } from '@Contexts/Payments/Domain/Statement/StatementExceptions';

describe('StatementRange', () => {
  it('runs from a day up to the day before the other, each a day of the calendar', () => {
    const range = StatementRange.from({ from: '2026-03-01', to: '2026-03-04' });
    expect(range.isFailure()).toBe(false);
    expect(range.data).toMatchObject({ from: '2026-03-01', to: '2026-03-04' });
  });

  it('refuses a range that holds no day: from is not before to', () => {
    expect(StatementRange.from({ from: '2026-03-04', to: '2026-03-04' }).error).toBeInstanceOf(StatementRangeHasNoDay);
    expect(StatementRange.from({ from: '2026-03-05', to: '2026-03-04' }).error).toBeInstanceOf(StatementRangeHasNoDay);
  });

  it('refuses a day that is not written YYYY-MM-DD or is not in the calendar', () => {
    expect(StatementRange.from({ from: '1 March', to: '2026-03-04' }).error).toBeInstanceOf(StatementDateInvalid);
    expect(StatementRange.from({ from: '2026-03-01', to: '2026-02-30' }).error).toBeInstanceOf(StatementDateInvalid);
    expect(StatementRange.from({ from: '2026-13-01', to: '2026-03-04' }).error).toBeInstanceOf(StatementDateInvalid);
  });
});
