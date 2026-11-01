import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';
import { Hold } from '@Contexts/Booking/Domain/Hold/Hold';
import { HoldLimit, MAX_HOLDS_PER_TRAVELLER } from '@Contexts/Booking/Domain/Hold/HoldLimit';

const AT = '2026-07-01T10:00:00.000Z';
const stay = (from: string, to: string) => NightRange.create({ from, to }).data as NightRange;

const newHold = (at = AT) =>
  Hold.start({
    travellerId: 'tomas',
    listingId: 'loft',
    stay: stay('2026-08-01', '2026-08-04'),
    guests: 2,
    ttlSeconds: 900,
    at,
  });

describe('Hold', () => {
  it('runs for the time asked after it is made, and records that its nights are held', () => {
    const hold = newHold();

    expect(hold.expiresAt).toBe('2026-07-01T10:15:00.000Z');
    expect(hold.status).toBe('running');
    expect(hold.isRunning(AT)).toBe(true);
    expect(hold.pullDomainEvents()).toEqual([
      expect.objectContaining({
        name: 'NightsHeldEvent',
        payload: {
          holdId: hold._id.value,
          listingId: 'loft',
          travellerId: 'tomas',
          from: '2026-08-01',
          to: '2026-08-04',
          expiresAt: '2026-07-01T10:15:00.000Z',
        },
      }),
    ]);
  });

  it('is over once its time has passed, and says so when it is released or used then', () => {
    const hold = newHold();
    const later = '2026-07-01T10:15:00.000Z';

    expect(hold.isRunning(later)).toBe(false);
    expect(hold.release({ at: later }).error?.type).toBe('HoldNotRunning');
    expect(hold.use({ at: later }).error?.type).toBe('HoldNotRunning');
  });

  it('is released once, and records it', () => {
    const hold = newHold();
    hold.pullDomainEvents();

    expect(hold.release({ at: AT }).isSuccess()).toBe(true);
    expect(hold.status).toBe('released');
    expect(hold.isRunning(AT)).toBe(false);
    expect(hold.pullDomainEvents().map(event => event.name)).toEqual(['HoldReleasedEvent']);
    expect(hold.release({ at: AT }).error?.type).toBe('HoldNotRunning');
  });

  it('is used up by a booking that shares one of its nights, and records it', () => {
    const hold = newHold();
    hold.pullDomainEvents();

    expect(hold.overlaps(stay('2026-08-03', '2026-08-06'))).toBe(true);
    expect(hold.overlaps(stay('2026-08-04', '2026-08-06'))).toBe(false);
    expect(hold.use({ at: AT }).isSuccess()).toBe(true);
    expect(hold.status).toBe('used');
    expect(hold.pullDomainEvents().map(event => event.name)).toEqual(['HoldUsedEvent']);
  });

  it('is rebuilt from storage without recording anything', () => {
    const hold = newHold();
    const rebuilt = Hold.fromSnapshot({ ...hold.toSnapshot(), version: 3 });

    expect(rebuilt.version).toBe(3);
    expect(rebuilt.toSnapshot()).toEqual({ ...hold.toSnapshot(), version: 3 });
    expect(rebuilt.pullDomainEvents()).toEqual([]);
  });
});

describe('HoldLimit', () => {
  it('allows a traveller up to three running holds, and refuses a fourth', () => {
    expect(MAX_HOLDS_PER_TRAVELLER).toBe(3);
    expect(HoldLimit.check(MAX_HOLDS_PER_TRAVELLER - 1).isSuccess()).toBe(true);
    expect(HoldLimit.check(MAX_HOLDS_PER_TRAVELLER).error?.type).toBe('TooManyHolds');
  });
});
