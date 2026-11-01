import { refundableOf } from './cancellation';
import type { QuoteLine } from '../quotes/quotes';

/** Three nights at 12000, a cleaning fee of 2500, a tourist tax of 1800 and a platform share of 0: 40300 in all. */
const LINES: QuoteLine[] = [
  { label: 'Nights', for: 'host', amount: 36_000 },
  { label: 'Cleaning fee', for: 'host', amount: 2_500 },
  { label: 'Tourist tax', for: 'external', amount: 1_800 },
  { label: 'Platform share', for: 'platform', amount: 0 },
];
const TOTAL = 40_300;
const TAX = 1_800;
/** The host's lines, which are the rest of the total: half of them is 19250. */
const HALF_OF_REST = 19_250;

describe('what a cancellation owes back', () => {
  describe('when the traveller cancels', () => {
    it('gives back the whole of a flexible stay 1 day or more before, and only the tax on the day of check-in', () => {
      const booking = { lines: LINES, cancellationPolicy: 'flexible' as const };
      expect(refundableOf(booking, 'traveller', 1)).toBe(TOTAL);
      expect(refundableOf(booking, 'traveller', 30)).toBe(TOTAL);
      expect(refundableOf(booking, 'traveller', 0)).toBe(TAX);
    });

    it('gives back the whole of a moderate stay 5 days or more before, half from 1 to 4 days before, and only the tax on the day', () => {
      const booking = { lines: LINES, cancellationPolicy: 'moderate' as const };
      expect(refundableOf(booking, 'traveller', 5)).toBe(TOTAL);
      expect(refundableOf(booking, 'traveller', 4)).toBe(TAX + HALF_OF_REST);
      expect(refundableOf(booking, 'traveller', 1)).toBe(TAX + HALF_OF_REST);
      expect(refundableOf(booking, 'traveller', 0)).toBe(TAX);
    });

    it('gives back half of a strict stay 7 days or more before, and only the tax after that', () => {
      const booking = { lines: LINES, cancellationPolicy: 'strict' as const };
      expect(refundableOf(booking, 'traveller', 30)).toBe(TAX + HALF_OF_REST);
      expect(refundableOf(booking, 'traveller', 7)).toBe(TAX + HALF_OF_REST);
      expect(refundableOf(booking, 'traveller', 6)).toBe(TAX);
      expect(refundableOf(booking, 'traveller', 0)).toBe(TAX);
    });

    it('rounds the half of the host’s lines down to the cent', () => {
      const booking = {
        lines: [{ label: 'Nights', for: 'host' as const, amount: 1_001 }],
        cancellationPolicy: 'strict' as const,
      };
      expect(refundableOf(booking, 'traveller', 7)).toBe(500);
    });

    it('refunds the tourist tax in full whatever the policy and the days, even when there is no stay to give back', () => {
      const booking = { lines: LINES, cancellationPolicy: 'strict' as const };
      expect(refundableOf(booking, 'traveller', 0)).toBe(TAX);
      const untaxed = { lines: LINES.filter(line => line.for !== 'external'), cancellationPolicy: 'strict' as const };
      expect(refundableOf(untaxed, 'traveller', 0)).toBe(0);
    });
  });

  describe('when the host cancels', () => {
    it('gives back everything, whatever the policy and however near the check-in', () => {
      for (const cancellationPolicy of ['flexible', 'moderate', 'strict'] as const) {
        for (const days of [0, 1, 4, 30]) {
          expect(refundableOf({ lines: LINES, cancellationPolicy }, 'host', days)).toBe(TOTAL);
        }
      }
    });
  });
});
