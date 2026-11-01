import { jest } from '@jest/globals';

/**
 * Freezes the clock of a test at a moment, so the stays it writes in a fixed future are ahead of today by the days the
 * booking window allows (ADR 21). Only `Date` is faked, and it moves on with the real clock, so the timers the server and
 * the database run on keep their meaning.
 */
export function freezeClockAt(now: string): void {
  jest.useFakeTimers({
    now: new Date(now),
    advanceTimers: true,
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}

export function releaseClock(): void {
  jest.useRealTimers();
}
