import { daysToCheckIn } from './Night';

describe('daysToCheckIn', () => {
  it('counts whole days from the UTC day of the moment to the check-in, as request 17 counts the notice of a stay', () => {
    const at = new Date('2026-11-03T23:30:00Z');
    expect(daysToCheckIn('2026-11-03', at)).toBe(0);
    expect(daysToCheckIn('2026-11-06', at)).toBe(3);
    expect(daysToCheckIn('2026-11-02', at)).toBe(-1);
  });

  it('starts the day at UTC midnight, not at the local hour of the moment', () => {
    expect(daysToCheckIn('2026-11-04', new Date('2026-11-03T00:00:00Z'))).toBe(1);
    expect(daysToCheckIn('2026-11-04', new Date('2026-11-03T23:59:59Z'))).toBe(1);
  });
});
