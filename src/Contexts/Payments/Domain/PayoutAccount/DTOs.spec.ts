import { weekdayOf } from './DTOs';

describe('weekdayOf (ADR 49)', () => {
  it('names the UTC weekday of a day, Monday first', () => {
    expect(weekdayOf('2026-11-02')).toBe('monday');
    expect(weekdayOf('2026-11-03')).toBe('tuesday');
    expect(weekdayOf('2026-11-08')).toBe('sunday');
    expect(weekdayOf('2026-11-09')).toBe('monday');
  });
});
