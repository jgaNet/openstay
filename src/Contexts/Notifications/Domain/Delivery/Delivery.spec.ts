import { Delivery, FIRST_RETRY_MS, LATER_RETRY_MS } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { NoticeAcceptedEvent, NoticeOwedEvent } from '@Contexts/Notifications/Domain/Delivery/Events/DeliveryEvents';

const AT = '2099-01-01T10:00:00.000Z';
const plus = (ms: number) => new Date(Date.parse(AT) + ms).toISOString();

describe('a delivery: one notice owed to a host', () => {
  it('is owed at once, with an id of its own and a body fixed when it is owed, and records that it was owed', () => {
    const delivery = Delivery.owe({ kind: 'booking-confirmed', hostId: 'host-1', bookingId: 'booking-1', at: AT });

    expect(delivery.notice).toEqual({
      id: expect.any(String),
      kind: 'booking-confirmed',
      hostId: 'host-1',
      bookingId: 'booking-1',
    });
    expect(delivery.isDueAt(AT)).toBe(true);
    expect(delivery.pullDomainEvents()).toEqual([
      NoticeOwedEvent.set({
        noticeId: delivery.notice.id,
        kind: 'booking-confirmed',
        hostId: 'host-1',
        bookingId: 'booking-1',
      }),
    ]);
  });

  it('is retried within a second of a failure, and at most five seconds after each later attempt', () => {
    const delivery = Delivery.owe({ kind: 'booking-requested', hostId: 'host-1', bookingId: 'booking-1', at: AT });

    expect(delivery.attemptFailed(AT).isFailure()).toBe(false);
    expect(FIRST_RETRY_MS).toBeLessThan(1000);
    expect(delivery.isDueAt(plus(FIRST_RETRY_MS - 1))).toBe(false);
    expect(delivery.isDueAt(plus(FIRST_RETRY_MS))).toBe(true);

    expect(delivery.attemptFailed(plus(FIRST_RETRY_MS + 2000)).isFailure()).toBe(false);
    const later = plus(FIRST_RETRY_MS + 2000 + LATER_RETRY_MS);
    expect(LATER_RETRY_MS).toBeLessThanOrEqual(5000);
    expect(delivery.isDueAt(plus(FIRST_RETRY_MS + 2000 + LATER_RETRY_MS - 1))).toBe(false);
    expect(delivery.isDueAt(later)).toBe(true);
  });

  it('is done once the service accepts it, records that, and is never sent again', () => {
    const delivery = Delivery.owe({ kind: 'booking-confirmed', hostId: 'host-1', bookingId: 'booking-1', at: AT });
    delivery.pullDomainEvents();

    expect(delivery.attemptAccepted(AT).isFailure()).toBe(false);

    expect(delivery.isAccepted()).toBe(true);
    expect(delivery.isDueAt(plus(10 * LATER_RETRY_MS))).toBe(false);
    expect(delivery.pullDomainEvents()).toEqual([
      NoticeAcceptedEvent.set({
        noticeId: delivery.notice.id,
        kind: 'booking-confirmed',
        hostId: 'host-1',
        bookingId: 'booking-1',
        attempts: 1,
        at: AT,
      }),
    ]);
    const again = delivery.attemptAccepted(plus(1000));
    expect(again.isFailure()).toBe(true);
    expect(delivery.attemptFailed(plus(1000)).isFailure()).toBe(true);
  });

  it('is rebuilt from storage without recording a fact, and refuses a stored kind it does not know', () => {
    const delivery = Delivery.owe({ kind: 'booking-confirmed', hostId: 'host-1', bookingId: 'booking-1', at: AT });
    const rebuilt = Delivery.fromSnapshot({ ...delivery.toSnapshot(), version: 1 });

    expect(rebuilt.notice).toEqual(delivery.notice);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => Delivery.fromSnapshot({ ...delivery.toSnapshot(), kind: 'sms' as never })).toThrow();
  });
});
