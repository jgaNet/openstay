import { PaymentCostsMonth } from './PaymentCostsMonth';

describe('A month of the payment costs (feature 83)', () => {
  it('runs from its first day in UTC up to the first day of the next month, which is not part of it', () => {
    const month = PaymentCostsMonth.create('2026-10');
    expect(month.isSuccess()).toBe(true);
    expect(month.data).toMatchObject({
      key: '2026-10',
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-11-01T00:00:00.000Z',
    });
  });

  it('rolls over the year in December', () => {
    expect(PaymentCostsMonth.create('2026-12').data).toMatchObject({
      from: '2026-12-01T00:00:00.000Z',
      to: '2027-01-01T00:00:00.000Z',
    });
  });

  it.each(['2026-13', '2026-00', '2026-1', '26-10', '2026/10', '2026-10-01', '', 'October', undefined, 202610])(
    'refuses %p, which is not a month',
    raw => {
      const month = PaymentCostsMonth.create(raw);
      expect(month.isFailure()).toBe(true);
      expect(month.error?.type).toBe('InvalidPaymentCostsMonth');
    },
  );
});
