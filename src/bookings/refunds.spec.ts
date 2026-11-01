import { QuoteLine } from '../quotes/quotes';
import { refundableAmount, refundableShare } from './refunds';

const lines: QuoteLine[] = [
  { label: 'nights', for: 'host', amount: 36001 },
  { label: 'cleaning fee', for: 'host', amount: 3000 },
  { label: 'tourist tax', for: 'external', amount: 1200 },
  { label: 'platform fee', for: 'platform', amount: 0 },
];
const booking = (cancellationPolicy: 'flexible' | 'moderate' | 'strict') => ({
  lines,
  cancellationPolicy,
  checkIn: '2026-11-20',
});
const daysBefore = (days: number) => new Date(Date.UTC(2026, 10, 20 - days)).toISOString().slice(0, 10);

describe('what a cancellation makes refundable', () => {
  it.each([
    ['flexible', 30, 'all'],
    ['flexible', 1, 'all'],
    ['flexible', 0, 'nothing'],
    ['moderate', 30, 'all'],
    ['moderate', 5, 'all'],
    ['moderate', 4, 'half'],
    ['moderate', 1, 'half'],
    ['moderate', 0, 'nothing'],
    ['strict', 30, 'half'],
    ['strict', 7, 'half'],
    ['strict', 6, 'nothing'],
    ['strict', 0, 'nothing'],
  ] as const)(
    'gives a traveller cancelling under %s, %i days before, %s of the host’s lines',
    (policy, days, share) => {
      expect(refundableShare(policy, days)).toBe(share);
    },
  );

  it('is the whole total when the host cancels, whatever the policy and the day', () => {
    for (const policy of ['flexible', 'moderate', 'strict'] as const) {
      expect(refundableAmount(booking(policy), 'host', daysBefore(0))).toBe(40201);
    }
  });

  it('always includes the tourist tax in full', () => {
    expect(refundableAmount(booking('strict'), 'traveller', daysBefore(0))).toBe(1200);
    expect(refundableAmount(booking('flexible'), 'traveller', daysBefore(0))).toBe(1200);
  });

  it('is everything for a traveller when the policy gives all of it', () => {
    expect(refundableAmount(booking('flexible'), 'traveller', daysBefore(1))).toBe(40201);
    expect(refundableAmount(booking('moderate'), 'traveller', daysBefore(5))).toBe(40201);
  });

  it('halves the host’s lines added together, rounded down to the cent, and adds the tax', () => {
    // (36001 + 3000) / 2 = 19500.5, rounded down
    expect(refundableAmount(booking('moderate'), 'traveller', daysBefore(4))).toBe(19500 + 1200);
    expect(refundableAmount(booking('strict'), 'traveller', daysBefore(7))).toBe(19500 + 1200);
  });

  it('counts days in calendar days, so the day before the check-in is 1 day before', () => {
    expect(refundableAmount(booking('flexible'), 'traveller', '2026-11-19')).toBe(40201);
    expect(refundableAmount(booking('flexible'), 'traveller', '2026-11-20')).toBe(1200);
  });
});
