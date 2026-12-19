import { nextTellingAt, tellingDecision } from './TellingRetries';

const FIRST = '2027-03-01T10:00:00.000Z';
const minutesAfter = (iso: string, minutes: number) => new Date(new Date(iso).getTime() + minutes * 60_000);

describe('TellingRetries (ADR 183)', () => {
  it('tells a booking that never failed', () => {
    expect(tellingDecision(null, new Date(FIRST))).toBe('tell');
  });

  it('waits one, five, thirty minutes, then an hour after each failure', () => {
    const delays = [1, 2, 3, 4, 10].map(
      attempts =>
        (nextTellingAt({ attempts, firstFailedAt: FIRST, lastFailedAt: FIRST }).getTime() - new Date(FIRST).getTime()) /
        60_000,
    );
    expect(delays).toEqual([1, 5, 30, 60, 60]);
  });

  it('waits before the delay, tells once it is past, and gives up three days after the first failure', () => {
    const failed = { attempts: 2, firstFailedAt: FIRST, lastFailedAt: FIRST };
    expect(tellingDecision(failed, minutesAfter(FIRST, 4))).toBe('wait');
    expect(tellingDecision(failed, minutesAfter(FIRST, 5))).toBe('tell');

    const late = { attempts: 70, firstFailedAt: FIRST, lastFailedAt: minutesAfter(FIRST, 71 * 60).toISOString() };
    expect(tellingDecision(late, minutesAfter(FIRST, 72 * 60 - 1))).toBe('wait');
    expect(tellingDecision(late, minutesAfter(FIRST, 72 * 60))).toBe('giveUp');
  });
});
