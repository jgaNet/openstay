import { ReconciliationDay } from '@Contexts/Payments/Domain/Reconciliation/ReconciliationDay';

describe('the day a reconciliation compares', () => {
  it('is a day of the calendar, written YYYY-MM-DD', () => {
    const day = ReconciliationDay.create('2026-03-01');
    expect(day.isSuccess()).toBe(true);
    expect(day.data?.value).toBe('2026-03-01');
  });

  it.each(['2026-02-30', '2026-13-01', '01-03-2026', '2026-3-1', 'today', ''])('refuses %p', raw => {
    expect(ReconciliationDay.create(raw).isFailure()).toBe(true);
  });
});
