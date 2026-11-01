import { QuoteLine } from '@Contexts/Booking/Domain/Quote/Quote';
import { daysBefore, refundableOf } from '@Contexts/Booking/Domain/Booking/Refund';

const CHECK_IN = '2026-12-10';

/** A stay of 30000 in nights and 3000 in cleaning (the host's, 33000), 2000 of tourist tax, and the platform's zero. */
const LINES: QuoteLine[] = [
  { label: 'Nights', for: 'host', amount: 30000 },
  { label: 'Cleaning fee', for: 'host', amount: 3000 },
  { label: 'Tourist tax', for: 'external', amount: 2000 },
  { label: 'Platform share', for: 'platform', amount: 0 },
];
const TAX = 2000;
const HOST = 33000;

/** The day `days` before check-in, at noon UTC, as a clock reading. */
function atDaysBefore(days: number): string {
  return new Date(Date.parse(`${CHECK_IN}T12:00:00Z`) - days * 86_400_000).toISOString();
}

const refund = (policy: string, days: number, by: 'traveller' | 'host' = 'traveller') =>
  refundableOf({ lines: LINES, policy, cancelledBy: by, checkIn: CHECK_IN, at: atDaysBefore(days) });

describe('refundableOf', () => {
  it('refunds the tourist tax in full whatever the policy and the days, and nothing of the host lines on the day', () => {
    expect(refund('strict', 0)).toBe(TAX);
    expect(refund('flexible', 0)).toBe(TAX);
    expect(refund('moderate', 0)).toBe(TAX);
  });

  it('refunds everything when the host cancels, whatever the policy and the days', () => {
    expect(refund('strict', 0, 'host')).toBe(TAX + HOST);
    expect(refund('flexible', -3, 'host')).toBe(TAX + HOST);
  });

  it('flexible: all of the host lines one day or more before, nothing on the day', () => {
    expect(refund('flexible', 1)).toBe(TAX + HOST);
    expect(refund('flexible', 30)).toBe(TAX + HOST);
  });

  it('moderate: all of the host lines five days or more before, half from one to four days, nothing on the day', () => {
    expect(refund('moderate', 5)).toBe(TAX + HOST);
    expect(refund('moderate', 4)).toBe(TAX + HOST / 2);
    expect(refund('moderate', 1)).toBe(TAX + HOST / 2);
  });

  it('strict: half the host lines seven days or more before, nothing after', () => {
    expect(refund('strict', 7)).toBe(TAX + HOST / 2);
    expect(refund('strict', 6)).toBe(TAX);
    expect(refund('strict', 1)).toBe(TAX);
  });

  it('rounds the half down to the cent, on the host lines added together', () => {
    const odd: QuoteLine[] = [
      { label: 'Nights', for: 'host', amount: 30001 },
      { label: 'Cleaning fee', for: 'host', amount: 3000 },
    ];
    expect(
      refundableOf({ lines: odd, policy: 'strict', cancelledBy: 'traveller', checkIn: CHECK_IN, at: atDaysBefore(7) }),
    ).toBe(16500);
  });

  it('counts the days from the day of the clock to the check-in day, in UTC', () => {
    expect(daysBefore(CHECK_IN, `${CHECK_IN}T23:59:59.000Z`)).toBe(0);
    expect(daysBefore(CHECK_IN, '2026-12-09T00:00:00.000Z')).toBe(1);
    expect(daysBefore(CHECK_IN, '2026-12-11T00:00:00.000Z')).toBe(-1);
  });

  it('refuses a stored policy that does not exist, as a programming error', () => {
    expect(() => refund('lenient', 10)).toThrow(/does not exist/);
  });
});
