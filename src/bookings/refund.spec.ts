import type { CancellationPolicy } from '../listings/listing';
import type { QuoteLine } from '../quotes/quote';
import { refundableAmount, RefundableStay } from './cancellation';

/** A stay of two guests for three nights, from 2026-11-10: host lines 38500, tourist tax 1800, total 40300. */
const lines: QuoteLine[] = [
  { label: 'Nights', for: 'host', amount: 36000 },
  { label: 'Cleaning fee', for: 'host', amount: 2500 },
  { label: 'Tourist tax', for: 'external', amount: 1800 },
  { label: 'OpenStay fee', for: 'platform', amount: 0 },
];
const TODAY = '2026-11-01';

function stay(overrides: Partial<RefundableStay> & { daysBeforeCheckIn?: number } = {}): RefundableStay {
  const { daysBeforeCheckIn = 10, ...rest } = overrides;
  const day = new Date(Date.parse(`${TODAY}T00:00:00Z`) + daysBeforeCheckIn * 24 * 60 * 60 * 1000);
  return {
    lines,
    total: 40300,
    cancellationPolicy: 'moderate',
    checkIn: day.toISOString().slice(0, 10),
    ...rest,
  };
}

describe('the refund of a cancelled stay', () => {
  describe('when the host cancels', () => {
    it.each(['flexible', 'moderate', 'strict'] as const)(
      'refunds the whole total under the %s policy, whatever the days to check-in',
      policy => {
        for (const daysBeforeCheckIn of [30, 3, 0, -2]) {
          expect(refundableAmount(stay({ cancellationPolicy: policy, daysBeforeCheckIn }), 'host', TODAY)).toBe(40300);
        }
      },
    );
  });

  describe('when the traveller cancels', () => {
    it.each<[CancellationPolicy, number, number]>([
      ['flexible', 1, 40300],
      ['flexible', 0, 1800],
      ['moderate', 5, 40300],
      ['moderate', 4, 21050],
      ['moderate', 1, 21050],
      ['moderate', 0, 1800],
      ['strict', 7, 21050],
      ['strict', 6, 1800],
      ['strict', 0, 1800],
    ])('under %s, cancelled %i days before check-in, gets back %i', (policy, daysBeforeCheckIn, owed) => {
      expect(refundableAmount(stay({ cancellationPolicy: policy, daysBeforeCheckIn }), 'traveller', TODAY)).toBe(owed);
    });

    it('gets back the tourist tax in full even when nothing of the host’s lines comes back', () => {
      expect(refundableAmount(stay({ cancellationPolicy: 'strict', daysBeforeCheckIn: 2 }), 'traveller', TODAY)).toBe(
        1800,
      );
    });

    it('gets back half of the host’s lines rounded down to the cent', () => {
      const odd = stay({
        cancellationPolicy: 'strict',
        daysBeforeCheckIn: 7,
        lines: [
          { label: 'Nights', for: 'host', amount: 12001 },
          { label: 'Tourist tax', for: 'external', amount: 0 },
        ],
        total: 12001,
      });
      expect(refundableAmount(odd, 'traveller', TODAY)).toBe(6000);
    });

    it('never gets back the platform’s lines', () => {
      const withFee = stay({
        cancellationPolicy: 'flexible',
        daysBeforeCheckIn: 10,
        lines: [...lines.slice(0, 3), { label: 'OpenStay fee', for: 'platform', amount: 500 }],
        total: 40800,
      });
      expect(refundableAmount(withFee, 'traveller', TODAY)).toBe(40300);
    });

    it('counts the days from today to check-in in whole days, across a month and a year end', () => {
      // Five days from 2026-12-30 to 2027-01-04: all under moderate, four days to 2027-01-03: half.
      const yearEnd = { ...stay(), cancellationPolicy: 'moderate' as const };
      expect(refundableAmount({ ...yearEnd, checkIn: '2027-01-04' }, 'traveller', '2026-12-30')).toBe(40300);
      expect(refundableAmount({ ...yearEnd, checkIn: '2027-01-03' }, 'traveller', '2026-12-30')).toBe(21050);
    });

    it('gets back nothing of the host’s lines once the stay has begun, whatever the policy', () => {
      for (const policy of ['flexible', 'moderate', 'strict'] as const) {
        expect(refundableAmount(stay({ cancellationPolicy: policy, daysBeforeCheckIn: -1 }), 'traveller', TODAY)).toBe(
          1800,
        );
      }
    });
  });
});
