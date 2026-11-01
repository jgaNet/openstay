import { Delivery, RETRY_AFTER_MS } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { NoticeAcceptedEvent, NoticeOwedEvent } from '@Contexts/Notifications/Domain/Delivery/Events/DeliveryEvents';

const at = new Date('2026-11-01T10:00:00.000Z');
const later = (ms: number) => new Date(at.getTime() + ms);
const owe = (kind = 'booking-confirmed') => Delivery.owe({ kind, hostId: 'host-1', bookingId: 'booking-1' }, at);

describe('a Delivery', () => {
  it('is owed with its body fixed, due at once, and records NoticeOwed', () => {
    const owed = owe();
    if (owed.isFailure()) throw owed.error;
    const delivery = owed.data;
    expect(delivery.notice).toEqual({
      id: delivery._id.value,
      kind: 'booking-confirmed',
      hostId: 'host-1',
      bookingId: 'booking-1',
    });
    expect(delivery.isDueAt(at)).toBe(true);
    const events = delivery.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(NoticeOwedEvent);
  });

  it('refuses a kind of notice that is not a new booking or request', () => {
    const owed = owe('booking-accepted');
    expect(owed.isFailure() && owed.error.type).toBe('UnknownNoticeKind');
  });

  it('is due again within a second of a first refusal, and within five seconds of every later one', () => {
    const owed = owe();
    if (owed.isFailure()) throw owed.error;
    const delivery = owed.data;
    delivery.refused(at);
    expect(delivery.isDueAt(later(RETRY_AFTER_MS[0] - 1))).toBe(false);
    expect(delivery.isDueAt(later(999))).toBe(true);
    for (let attempt = 0; attempt < 10; attempt++) delivery.refused(at);
    expect(delivery.isDueAt(later(4999))).toBe(true);
    expect(delivery.notice.id).toBe(delivery._id.value);
  });

  it('once accepted, records NoticeAccepted and is never due again', () => {
    const owed = owe();
    if (owed.isFailure()) throw owed.error;
    const delivery = owed.data;
    delivery.pullDomainEvents();
    delivery.refused(at);
    expect(delivery.accept(later(2000)).isSuccess()).toBe(true);
    expect(delivery.pullDomainEvents()[0]).toBeInstanceOf(NoticeAcceptedEvent);
    expect(delivery.isDueAt(later(60000))).toBe(false);
    const again = delivery.accept(later(3000));
    expect(again.isFailure() && again.error.type).toBe('NoticeAlreadyAccepted');
    const rebuilt = Delivery.fromSnapshot(delivery.toSnapshot());
    expect(rebuilt.accepted).toBe(true);
    expect(rebuilt.attempts).toBe(2);
  });
});
