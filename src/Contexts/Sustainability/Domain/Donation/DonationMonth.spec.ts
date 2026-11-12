import { DonationMonth } from './DonationMonth';

describe('DonationMonth (request 81)', () => {
  it('runs from the first day of the month in UTC, up to the first day of the next', () => {
    const r = DonationMonth.create('2026-05');
    if (r.isFailure()) throw new Error('refused');
    expect(r.data).toMatchObject({ from: '2026-05-01T00:00:00.000Z', to: '2026-06-01T00:00:00.000Z' });
  });

  it('wraps the year after December', () => {
    const r = DonationMonth.create('2026-12');
    if (r.isFailure()) throw new Error('refused');
    expect(r.data).toMatchObject({ from: '2026-12-01T00:00:00.000Z', to: '2027-01-01T00:00:00.000Z' });
  });

  it('refuses anything that is not YYYY-MM', () => {
    for (const raw of ['2026-00', '2026-13', '26-05', '2026-5', '2026-05-01', undefined, 202605]) {
      expect(DonationMonth.create(raw).isFailure()).toBe(true);
    }
  });
});
