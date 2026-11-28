import { TouristTaxMonth } from './TouristTaxMonth';

function monthOf(raw: unknown): { from: string; to: string } {
  const result = TouristTaxMonth.create(raw);
  if (result.isFailure()) throw new Error(`${String(raw)} should be a month`);
  return { from: result.data.from, to: result.data.to };
}

describe('A month the tourist tax is read of is written YYYY-MM (ADR 42)', () => {
  it('runs from its first day up to the first day of the next month, not included', () => {
    expect(monthOf('2031-03')).toEqual({ from: '2031-03-01', to: '2031-04-01' });
  });

  it('rolls over the year from December', () => {
    expect(monthOf('2031-12')).toEqual({ from: '2031-12-01', to: '2032-01-01' });
  });

  it('refuses anything that is not a month, with the reason the domain gave', () => {
    for (const raw of ['2031-13', '2031-00', '2031-3', '31-03', '2031-03-01', '', undefined, 202603]) {
      const result = TouristTaxMonth.create(raw);
      expect(result.isFailure()).toBe(true);
      if (result.isFailure()) expect(result.error.type).toBe('InvalidTouristTaxMonth');
    }
  });
});
