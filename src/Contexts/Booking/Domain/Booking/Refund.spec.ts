import { QuoteLine } from '@Contexts/Booking/Domain/Quote/QuoteReadModels';

import { daysBefore, refundableOf } from './Refund';

// A stay of 3 nights at 100.00 a night, a 20.00 cleaning fee and 5.00 tourist tax a guest a night for 2 guests:
// the host's lines are 320.00 (half 160.00), the tax is 30.00, the total 350.00.
const lines: QuoteLine[] = [
  { label: 'Nights', for: 'host', amount: 30000 },
  { label: 'Cleaning fee', for: 'host', amount: 2000 },
  { label: 'Tourist tax', for: 'external', amount: 3000 },
  { label: 'Platform share', for: 'platform', amount: 0 },
];
const now = new Date('2027-03-01T10:00:00Z');
/** A check-in the given number of days after `now`'s day. */
const checkInIn = (days: number) => new Date(now.getTime() + days * 86400000).toISOString().slice(0, 10);

const refund = (by: 'traveller' | 'host', policy: string, days: number, at: Date = now) =>
  refundableOf({ by, policy, checkIn: checkInIn(days), lines, at });

describe('What a cancellation owes back', () => {
  it('always refunds the tourist tax in full, and the host’s lines follow the booking’s policy by the days before check-in', () => {
    expect(refund('traveller', 'flexible', 1)).toBe(35000);
    expect(refund('traveller', 'flexible', 0)).toBe(3000);
    expect(refund('traveller', 'moderate', 5)).toBe(35000);
    expect(refund('traveller', 'moderate', 1)).toBe(3000 + 16000);
    expect(refund('traveller', 'moderate', 0)).toBe(3000);
    expect(refund('traveller', 'strict', 7)).toBe(3000 + 16000);
    expect(refund('traveller', 'strict', 6)).toBe(3000);
  });

  it('keeps the moderate policy’s boundaries: all from 5 days, half from 1 to 4, nothing on the day', () => {
    expect(refund('traveller', 'moderate', 4)).toBe(3000 + 16000);
    expect(refund('traveller', 'moderate', 5)).toBe(35000);
  });

  it('refunds everything when the host cancels, whatever the policy and the days', () => {
    expect(refund('host', 'strict', 0)).toBe(35000);
    expect(refund('host', 'flexible', 30)).toBe(35000);
  });

  it('refunds nothing of the stay once check-in has begun, the tax aside', () => {
    expect(refund('traveller', 'flexible', -1)).toBe(3000);
    expect(refund('traveller', 'strict', -3)).toBe(3000);
  });

  it('rounds a half down to the cent, of the host’s lines added together', () => {
    const odd: QuoteLine[] = [
      { label: 'Nights', for: 'host', amount: 10001 },
      { label: 'Tourist tax', for: 'external', amount: 0 },
    ];
    expect(refundableOf({ by: 'traveller', policy: 'strict', checkIn: checkInIn(7), lines: odd, at: now })).toBe(5000);
  });

  it('counts the days in UTC from the UTC day of the cancellation', () => {
    expect(daysBefore('2027-03-02', new Date('2027-03-01T23:59:00Z'))).toBe(1);
    expect(daysBefore('2027-03-02', new Date('2027-03-02T00:00:00Z'))).toBe(0);
  });

  it('refuses a policy it does not know, as corrupted state', () => {
    expect(() => refund('traveller', 'lenient', 10)).toThrow('Unknown cancellation policy');
  });
});

describe('The card fee line is never refunded (feature 90)', () => {
  const withFee: QuoteLine[] = [...lines, { label: 'cardFee', for: 'external', amount: 167 }];
  const owed = (by: 'traveller' | 'host' | 'platform', policy: string, days: number) =>
    refundableOf({ by, policy, checkIn: checkInIn(days), lines: withFee, at: now });

  it('leaves the line out whoever cancels, the tourist tax and the policy being as they were', () => {
    expect(owed('traveller', 'flexible', 1)).toBe(35000);
    expect(owed('traveller', 'flexible', 0)).toBe(3000);
    expect(owed('traveller', 'moderate', 1)).toBe(3000 + 16000);
    expect(owed('host', 'strict', 0)).toBe(35000);
    expect(owed('platform', 'strict', 0)).toBe(35000);
  });
});
