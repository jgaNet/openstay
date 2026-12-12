import { Id } from '@Architecture/Domain';

import { NightRange } from '@Contexts/Booking/Domain/Calendar/NightRange';

import { OutsideStay, stayed } from './OutsideStay';
import { OutsideStayDetails } from './OutsideStayDetails';

const host = { id: new Id('host-1'), managesOrganisation: false };
const manager = { id: new Id('manager-1'), managesOrganisation: true };
const stranger = { id: new Id('someone'), managesOrganisation: false };
const at = new Date('2027-03-01T12:00:00Z');

const details = (raw: Record<string, unknown>) => OutsideStayDetails.create(raw);
const range = (from: string, to: string) => NightRange.create({ from, to }).data as NightRange;

function imported(url = 'https://www.airbnb.com/calendar/ical/1.ics'): OutsideStay {
  return OutsideStay.importedFrom({
    listingId: 'listing-1',
    hostId: host.id,
    url,
    uid: 'event-1',
    from: '2027-04-01',
    to: '2027-04-04',
  });
}

function recorded(raw: Record<string, unknown> = {}): OutsideStay {
  return OutsideStay.recordedByHand({
    listingId: 'listing-1',
    hostId: host.id,
    by: host,
    range: range('2027-05-01', '2027-05-03'),
    details: details(raw).data as OutsideStayDetails,
  }).data as OutsideStay;
}

const names = (stay: OutsideStay) => stay.pullDomainEvents().map(event => event.name);

describe('OutsideStay (the outside-stays storm)', () => {
  it('is born from an event an outside calendar holds, followed by its UID, its channel guessed from the address', () => {
    const stay = imported();

    expect(stay.follows('https://www.airbnb.com/calendar/ical/1.ics', 'event-1')).toBe(true);
    expect(stay.follows('https://www.airbnb.com/calendar/ical/1.ics', 'event-2')).toBe(false);
    expect(stay.toView()).toMatchObject({
      source: 'imported',
      checkIn: '2027-04-01',
      checkOut: '2027-04-04',
      nights: 3,
      channel: 'airbnb',
      guestName: null,
      status: 'active',
      stayed: true,
    });
    expect(stay.pullDomainEvents().map(event => [event.name, event.payload])).toEqual([
      [
        'OutsideStayRecordedEvent',
        { id: stay.id, listingId: 'listing-1', source: 'imported', from: '2027-04-01', to: '2027-04-04' },
      ],
    ]);
    expect(imported('https://calendar.example.com/x.ics').toView().channel).toBe('other');
  });

  it('moves with its event, and records it only when the dates changed', () => {
    const stay = imported();
    stay.pullDomainEvents();

    expect(stay.followEvent('2027-04-01', '2027-04-04')).toBe(false);
    expect(stay.followEvent('2027-04-02', '2027-04-06')).toBe(true);
    expect(stay.toView()).toMatchObject({ checkIn: '2027-04-02', checkOut: '2027-04-06', nights: 4 });
    expect(names(stay)).toEqual(['OutsideStayMovedEvent']);
  });

  it('ends once when its event leaves its calendar, and counts in the figures only if it was stayed', () => {
    const before = imported();
    before.endWithEvent(new Date('2027-03-20T00:00:00Z'));
    before.endWithEvent(new Date('2027-03-21T00:00:00Z'));
    expect(names(before)).toEqual(['OutsideStayRecordedEvent', 'OutsideStayEndedEvent']);
    expect(before.toView()).toMatchObject({ status: 'ended', stayed: false });
    expect(before.followEvent('2027-04-02', '2027-04-06')).toBe(false);

    const after = imported();
    after.endWithEvent(new Date('2027-04-05T00:00:00Z'));
    expect(after.toView()).toMatchObject({ status: 'ended', stayed: true });
  });

  it('is recorded by hand by the host or a manager of its organisation, with what they say of it, and by nobody else', () => {
    const stay = recorded({
      channel: 'phone',
      guestName: '  Ada Lovelace ',
      guests: 2,
      amount: 24000,
      currency: 'EUR',
    });
    expect(stay.toView()).toMatchObject({
      source: 'recorded',
      channel: 'phone',
      guestName: 'Ada Lovelace',
      guests: 2,
      amount: 24000,
      currency: 'EUR',
      notes: null,
    });
    expect(names(stay)).toEqual(['OutsideStayRecordedEvent']);

    const byManager = OutsideStay.recordedByHand({
      listingId: 'listing-1',
      hostId: host.id,
      by: manager,
      range: range('2027-05-01', '2027-05-03'),
      details: details({}).data as OutsideStayDetails,
    });
    expect(byManager.isSuccess()).toBe(true);

    const refused = OutsideStay.recordedByHand({
      listingId: 'listing-1',
      hostId: host.id,
      by: stranger,
      range: range('2027-05-01', '2027-05-03'),
      details: details({}).data as OutsideStayDetails,
    });
    expect(refused.error?.type).toBe('NotTheStayHost');
  });

  it.each([
    [{ channel: 'expedia' }, 'InvalidOutsideChannel'],
    [{ guestName: 'x'.repeat(101) }, 'InvalidOutsideGuestName'],
    [{ guestName: 42 }, 'InvalidOutsideGuestName'],
    [{ guests: 0 }, 'InvalidOutsideGuests'],
    [{ guests: 2.5 }, 'InvalidOutsideGuests'],
    [{ guests: 51 }, 'InvalidOutsideGuests'],
    [{ amount: -1 }, 'InvalidOutsideAmount'],
    [{ amount: 10.5 }, 'InvalidOutsideAmount'],
    [{ currency: 'USD' }, 'InvalidCurrency'],
    [{ notes: 'x'.repeat(2001) }, 'InvalidOutsideNotes'],
  ])('refuses %j by its rule’s name', (raw, rule) => {
    expect(details(raw).error?.type).toBe(rule);
  });

  it('refuses an amount with no currency', () => {
    const stay = imported();
    expect(stay.completeWith(host, details({ amount: 1000 }).data as OutsideStayDetails).error?.type).toBe(
      'OutsideAmountWithoutCurrency',
    );
  });

  it('is completed field by field: a field left out keeps what it has, one given as null clears it', () => {
    const stay = imported();
    stay.pullDomainEvents();

    expect(
      stay
        .completeWith(
          host,
          details({ channel: 'bookingCom', guestName: 'Grace', guests: 3, amount: 50000, currency: 'GBP' })
            .data as OutsideStayDetails,
        )
        .isSuccess(),
    ).toBe(true);
    expect(
      stay
        .completeWith(manager, details({ guestName: null, notes: 'Late arrival' }).data as OutsideStayDetails)
        .isSuccess(),
    ).toBe(true);

    expect(stay.toView()).toMatchObject({
      channel: 'bookingCom',
      guestName: null,
      guests: 3,
      amount: 50000,
      currency: 'GBP',
      notes: 'Late arrival',
      checkIn: '2027-04-01',
      checkOut: '2027-04-04',
    });
    expect(names(stay)).toEqual(['OutsideStayCompletedEvent', 'OutsideStayCompletedEvent']);
    expect(stay.completeWith(stranger, details({}).data as OutsideStayDetails).error?.type).toBe('NotTheStayHost');
  });

  it('is cancelled by its host when it was recorded by hand, once; an imported stay is refused by name', () => {
    const stay = recorded();
    stay.pullDomainEvents();

    expect(stay.cancelRecorded(stranger).error?.type).toBe('NotTheStayHost');
    expect(stay.cancelRecorded(host).isSuccess()).toBe(true);
    expect(stay.cancelRecorded(host).error?.type).toBe('OutsideStayCancelled');
    expect(stay.completeWith(host, details({ guests: 2 }).data as OutsideStayDetails).error?.type).toBe(
      'OutsideStayCancelled',
    );
    expect(names(stay)).toEqual(['OutsideStayCancelledEvent']);
    expect(stayed(stay.toSnapshot())).toBe(false);

    expect(imported().cancelRecorded(host).error?.type).toBe('ImportedStayNotCancellable');
  });

  it("erases its guest's name three years after the stay ended, at the clock's time, and keeps the stay and its figures", () => {
    const stay = recorded({ guestName: 'Ada', amount: 24000, currency: 'EUR' });
    stay.pullDomainEvents();

    expect(stay.guestErasedOn).toBe('2030-05-03');
    expect(stay.eraseGuestWhenDue(new Date('2030-05-02T23:59:59Z'))).toBe(false);
    expect(stay.eraseGuestWhenDue(new Date('2030-05-03T00:00:00Z'))).toBe(true);
    expect(stay.eraseGuestWhenDue(new Date('2030-05-04T00:00:00Z'))).toBe(false);

    expect(stay.toView()).toMatchObject({ guestName: null, guestErased: true, amount: 24000, status: 'active' });
    expect(names(stay)).toEqual(['OutsideGuestErasedEvent']);
  });

  it("erases its guest's name at once when its host's account closes", () => {
    const stay = recorded({ guestName: 'Ada' });
    stay.pullDomainEvents();

    expect(stay.eraseGuestOfClosedHost(at)).toBe(true);
    expect(stay.eraseGuestOfClosedHost(at)).toBe(false);
    expect(names(stay)).toEqual(['OutsideGuestErasedEvent']);
  });

  it('is rebuilt from storage without recording, and refuses storage it cannot read', () => {
    const stay = recorded({ guestName: 'Ada' });
    const again = OutsideStay.fromSnapshot(stay.toSnapshot());

    expect(again.toSnapshot()).toEqual(stay.toSnapshot());
    expect(again.pullDomainEvents()).toEqual([]);
    expect(() => OutsideStay.fromSnapshot({ ...stay.toSnapshot(), status: 'gone' as never })).toThrow();
    expect(() => OutsideStay.fromSnapshot({ ...stay.toSnapshot(), channel: 'expedia' as never })).toThrow();
  });
});
