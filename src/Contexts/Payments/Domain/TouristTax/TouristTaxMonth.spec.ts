import { TouristTaxMonth } from '@Contexts/Payments/Domain/TouristTax/TouristTaxMonth';

describe('the month the tourist tax is read for', () => {
  it('is the days from its first day up to the first day of the next month', () => {
    const month = TouristTaxMonth.from('2030-02');
    expect(month.isSuccess()).toBe(true);
    expect(month.data).toMatchObject({ month: '2030-02', from: '2030-02-01', to: '2030-03-01' });
  });

  it('runs into the next year after December', () => {
    expect(TouristTaxMonth.from('2030-12').data).toMatchObject({ from: '2030-12-01', to: '2031-01-01' });
  });

  it('is refused unless it is written YYYY-MM and is a month of the calendar', () => {
    for (const raw of ['2030-13', '2030-00', '2030-1', '2030-02-01', 'February', '', '30-02']) {
      expect(TouristTaxMonth.from(raw).isFailure()).toBe(true);
    }
  });
});
