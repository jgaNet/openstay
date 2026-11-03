import { StatementRange } from './StatementRange';

describe('A statement runs over days from the first up to, not including, the last (ADR 39)', () => {
  it('takes a range of real days, the first before the last, as UTC instants', () => {
    const range = StatementRange.create({ from: '2031-03-01', to: '2031-04-01' });
    expect(range.isFailure()).toBe(false);
    expect(range.data).toMatchObject({ from: '2031-03-01', to: '2031-04-01' });
    expect(range.data!.fromInstant).toBe('2031-03-01T00:00:00.000Z');
    expect(range.data!.toInstant).toBe('2031-04-01T00:00:00.000Z');
  });

  it('refuses a range that runs backwards or is empty', () => {
    expect(StatementRange.create({ from: '2031-03-12', to: '2031-03-12' }).isFailure()).toBe(true);
    expect(StatementRange.create({ from: '2031-03-12', to: '2031-03-11' }).isFailure()).toBe(true);
  });

  it('refuses what is not a day of the calendar', () => {
    expect(StatementRange.create({ from: '2031-02-30', to: '2031-03-12' }).isFailure()).toBe(true);
    expect(StatementRange.create({ from: '2031-3-1', to: '2031-03-12' }).isFailure()).toBe(true);
    expect(StatementRange.create({ from: '2031-03-01T00:00', to: '2031-03-12' }).isFailure()).toBe(true);
    expect(StatementRange.create({ from: undefined, to: '2031-03-12' }).isFailure()).toBe(true);
    expect(StatementRange.create({ from: '2031-03-01', to: 12 }).isFailure()).toBe(true);
  });
});
