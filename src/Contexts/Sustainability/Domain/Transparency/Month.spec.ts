import { Month } from './Month';

describe('Month (feature 82)', () => {
  it('is a calendar month written YYYY-MM, from its first day in UTC up to the first day of the next month', () => {
    const october = Month.create('2026-10');
    expect(october.isSuccess()).toBe(true);
    if (october.isFailure()) return;
    expect(october.data).toMatchObject({
      key: '2026-10',
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-11-01T00:00:00.000Z',
    });
  });

  it('runs December into the next year', () => {
    const december = Month.create('2026-12');
    expect(december.isSuccess() && december.data.to).toBe('2027-01-01T00:00:00.000Z');
  });

  it('is refused when it is not YYYY-MM, a month of 1 to 12', () => {
    for (const raw of ['2026-13', '2026-00', '2026-1', '2026-10-01', '26-10', '', undefined, 202610]) {
      const refused = Month.create(raw);
      expect(refused.isFailure()).toBe(true);
      if (refused.isSuccess()) return;
      expect(refused.error.type).toBe('InvalidMonth');
    }
  });
});
