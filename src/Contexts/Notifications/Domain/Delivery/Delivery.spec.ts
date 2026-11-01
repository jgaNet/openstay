import { Delivery } from '@Contexts/Notifications/Domain/Delivery/Delivery';
import { NoticeAcceptedEvent, NoticeOwedEvent } from '@Contexts/Notifications/Domain/Delivery/Events/DeliveryEvents';

const owed = () => Delivery.create({ kind: 'booking-confirmed', hostId: 'host-1', bookingId: 'booking-1' }).data!;

describe('Delivery', () => {
  it('is owed with a body fixed at its creation, under its own id, and records that it is owed', () => {
    const delivery = owed();
    expect(delivery.body()).toEqual({
      id: delivery.id.value,
      kind: 'booking-confirmed',
      hostId: 'host-1',
      bookingId: 'booking-1',
    });
    expect(delivery.accepted).toBe(false);
    expect(delivery.pullDomainEvents()).toEqual([
      NoticeOwedEvent.set({
        noticeId: delivery.id.value,
        kind: 'booking-confirmed',
        hostId: 'host-1',
        bookingId: 'booking-1',
      }),
    ]);
  });

  it('refuses a kind of notice the service does not know', () => {
    const result = Delivery.create({ kind: 'booking-accepted', hostId: 'host-1', bookingId: 'booking-1' });
    expect(result.isFailure()).toBe(true);
    expect(result.error?.constructor.name).toBe('NoticeKindUnknown');
  });

  it('is accepted once: a second acceptance records nothing', () => {
    const delivery = owed();
    delivery.pullDomainEvents();
    expect(delivery.accept().isSuccess()).toBe(true);
    expect(delivery.accept().isSuccess()).toBe(true);
    const events = delivery.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(NoticeAcceptedEvent);
    expect(delivery.accepted).toBe(true);
  });

  it('is rebuilt from its snapshot without recording anything, and throws on corrupted data', () => {
    const snapshot = owed().toSnapshot();
    const rebuilt = Delivery.fromSnapshot(snapshot);
    expect(rebuilt.toSnapshot()).toEqual(snapshot);
    expect(rebuilt.pullDomainEvents()).toEqual([]);
    expect(() => Delivery.fromSnapshot({ ...snapshot, kind: 'nope' as never })).toThrow();
  });
});
