import { Agenda, visitOfEntry } from './Agenda';
import {
  ActivityPassedEvent,
  AgendaCalendarLinkRenewedEvent,
  AgendaEntryAddedEvent,
  AgendaEntryAttachedEvent,
  AgendaEntryReturnedEvent,
  AgendaOpenedEvent,
} from './AgendaEvents';
import { agendaItems } from './AgendaCalendar';
import { AGENDA_LIMITS } from './DTOs';
import { Trip } from '@Contexts/Trips/Domain/Trip/Trip';

const at = new Date('2027-03-01T10:00:00Z');
const opened = () => Agenda.open({ ownerId: 'ana', calendarSecret: 's1', at }).data!;

describe('Agenda (ADR 193)', () => {
  it('opens empty with the fact, and keeps something to do with an id of its own', () => {
    const agenda = opened();
    expect(agenda.pullDomainEvents().map(e => e.constructor)).toEqual([AgendaOpenedEvent]);
    const kept = agenda.keep({ entry: { title: 'Concert', day: '2027-03-06', time: '20:30', kind: 'culture' }, at });
    expect(kept.isSuccess()).toBe(true);
    expect(agenda.toSnapshot().entries).toEqual([
      expect.objectContaining({ id: kept.data, title: 'Concert', day: '2027-03-06', time: '20:30', source: null }),
    ]);
    expect(agenda.pullDomainEvents().map(e => e.constructor)).toEqual([AgendaEntryAddedEvent]);
  });

  it('refuses what a visit refuses, and a source with no name', () => {
    const agenda = opened();
    expect(agenda.keep({ entry: { title: '', day: '2027-03-06' }, at }).error?.type).toBe('InvalidVisit');
    expect(agenda.keep({ entry: { title: 'x', day: '2027-03-06', url: 'ftp://x' }, at }).error?.type).toBe(
      'InvalidVisit',
    );
    expect(agenda.keep({ entry: { title: 'x', day: '2027-03-06', source: { provider: ' ' } }, at }).error?.type).toBe(
      'InvalidVisit',
    );
  });

  it('refuses DuplicateAgendaEntry: the same source id on the same day, or the same title the same day at the same time', () => {
    const agenda = opened();
    const source = { provider: 'DATAtourisme', externalId: 'concert' };
    const first = agenda.keep({ entry: { title: 'Concert', day: '2027-03-06', source }, at }).data!;
    const again = agenda.keep({ entry: { title: 'Autre titre', day: '2027-03-06', source }, at });
    expect(again.error?.type).toBe('DuplicateAgendaEntry');
    expect(again.error?.context).toEqual({ entryId: first });
    expect(agenda.keep({ entry: { title: ' concert ', day: '2027-03-06' }, at }).error?.type).toBe(
      'DuplicateAgendaEntry',
    );
    // Another day, or another time, is another thing.
    expect(agenda.keep({ entry: { title: 'Concert', day: '2027-03-07', source }, at }).isSuccess()).toBe(true);
    expect(agenda.keep({ entry: { title: 'Concert', day: '2027-03-06', time: '21:00' }, at }).isSuccess()).toBe(true);
  });

  it('refuses TooManyAgendaEntries past 500, and does not refuse two things at the same time', () => {
    const agenda = opened();
    for (let i = 0; i < AGENDA_LIMITS.entries; i++) {
      expect(agenda.keep({ entry: { title: `Chose ${i}`, day: '2027-03-06', time: '10:00' }, at }).isSuccess()).toBe(
        true,
      );
    }
    expect(agenda.keep({ entry: { title: 'Encore', day: '2027-03-06' }, at }).error?.type).toBe('TooManyAgendaEntries');
  });

  it('changes and removes an entry; an unknown one is not found', () => {
    const agenda = opened();
    const id = agenda.keep({ entry: { title: 'Musée', day: '2027-03-06' }, at }).data!;
    expect(agenda.changeEntry({ entryId: id, changes: { time: '14:00', reservation: 'needed' }, at }).isSuccess()).toBe(
      true,
    );
    expect(agenda.toSnapshot().entries[0]).toMatchObject({ time: '14:00', reservation: 'needed' });
    expect(agenda.changeEntry({ entryId: 'nope', changes: {}, at }).error?.type).toBe('NotFound');
    expect(agenda.removeEntry({ entryId: id, at }).isSuccess()).toBe(true);
    expect(agenda.toSnapshot().entries).toEqual([]);
  });

  it('moves an entry kept with when it can be done within it, VisitOutsideItsHours, and a trip takes it with it (the storm fresh-proposals)', () => {
    const agenda = opened();
    const window = [
      { day: '2027-03-06', opens: '10:00', closes: '18:00' },
      { day: '2027-03-07', opens: '10:00', closes: '12:00' },
    ];
    const id = agenda.keep({ entry: { title: 'Fair', day: '2027-03-06', time: '10:00', window }, at }).data!;
    expect(agenda.changeEntry({ entryId: id, changes: { day: '2027-03-07', time: '11:00' }, at }).isSuccess()).toBe(
      true,
    );
    expect(agenda.changeEntry({ entryId: id, changes: { day: '2027-03-08' }, at }).error?.type).toBe(
      'VisitOutsideItsHours',
    );
    expect(agenda.changeEntry({ entryId: id, changes: { time: '13:00' }, at }).error?.type).toBe(
      'VisitOutsideItsHours',
    );
    const entry = agenda.toSnapshot().entries[0];
    expect([entry.day, entry.time, entry.window]).toEqual(['2027-03-07', '11:00', window]);
    expect(visitOfEntry(entry).visit.window).toEqual(window);
    expect(agendaItems(agenda.toSnapshot(), [], '2027-03-01', null)[0].window).toEqual(window);
  });

  it('hands an entry over to a trip with the same id, and takes it back once', () => {
    const agenda = opened();
    const source = { provider: 'DATAtourisme', externalId: 'concert' };
    const id = agenda.keep({ entry: { title: 'Concert', day: '2027-03-06', source }, at }).data!;
    agenda.pullDomainEvents();
    const trip = Trip.plan({
      ownerId: 'ana',
      name: 'Rochelle',
      from: '2027-03-05',
      to: '2027-03-08',
      invitation: 'i',
      calendarSecret: 'c',
      at,
    }).data!;

    const entry = agenda.handOver({ entryId: id, tripId: trip.id, at });
    expect(trip.takeFromAgenda({ by: 'ana', ...visitOfEntry(entry.data!), at }).data).toBe(id);
    expect(agenda.toSnapshot().entries).toEqual([]);
    expect(trip.toSnapshot().visits.map(v => v.id)).toEqual([id]);
    expect(agenda.pullDomainEvents().map(e => e.constructor)).toEqual([AgendaEntryAttachedEvent]);

    const detached = trip.detachVisit({ by: 'ana', visitId: id, at });
    expect(detached.data!.source).toEqual(source);
    expect(agenda.takeBack({ ...detached.data!, tripId: trip.id, at }).data).toBe(true);
    expect(agenda.takeBack({ ...detached.data!, tripId: trip.id, at }).data).toBe(false);
    expect(agenda.toSnapshot().entries.map(e => [e.id, e.source])).toEqual([[id, source]]);
    expect(agenda.pullDomainEvents().map(e => e.constructor)).toEqual([AgendaEntryReturnedEvent]);
    expect(trip.toSnapshot().visits).toEqual([]);
  });

  it('a trip takes an entry only on its days, and remembers it came from an agenda', () => {
    const trip = Trip.plan({
      ownerId: 'ana',
      name: 'Rochelle',
      from: '2027-03-05',
      to: '2027-03-08',
      invitation: 'i',
      calendarSecret: 'c',
      at,
    }).data!;
    const agenda = opened();
    const id = agenda.keep({ entry: { title: 'Plus tard', day: '2027-04-01' }, at }).data!;
    const entry = agenda.handOver({ entryId: id, tripId: trip.id, at }).data!;
    expect(trip.takeFromAgenda({ by: 'ana', ...visitOfEntry(entry), at }).error?.type).toBe('VisitOutsideTrip');
    expect(trip.takeFromAgenda({ by: 'bob', ...visitOfEntry(entry), at }).error?.type).toBe('NotATripMember');
    const inside = { ...visitOfEntry(entry), visit: { ...visitOfEntry(entry).visit, day: '2027-03-06' } };
    trip.takeFromAgenda({ by: 'ana', ...inside, at });
    expect(trip.visitsFromAgendas()).toEqual([expect.objectContaining({ accountId: 'ana' })]);
    trip.removeVisit({ by: 'ana', visitId: id, at });
    expect(trip.visitsFromAgendas()).toEqual([]);
  });

  it('passes a thing to do once, keeping its last 1000 passes; refuses an id no source gives, InvalidProposal (the storm fresh-proposals)', () => {
    const agenda = opened();
    agenda.pullDomainEvents();
    expect(agenda.pass({ activityId: 'e-1', at }).data).toBe('e-1');
    expect(agenda.pullDomainEvents().map(e => e.constructor)).toEqual([ActivityPassedEvent]);
    expect(agenda.pass({ activityId: 'e-1', at }).isSuccess()).toBe(true);
    expect(agenda.pullDomainEvents()).toEqual([]);
    expect(agenda.pass({ activityId: '', at }).error?.type).toBe('InvalidProposal');
    for (let i = 0; i < AGENDA_LIMITS.passed; i++) agenda.pass({ activityId: `x-${i}`, at });
    const passed = agenda.toSnapshot().passed!.map(p => p.activityId);
    expect(passed).toHaveLength(AGENDA_LIMITS.passed);
    expect(passed[0]).toBe('x-0');
    expect(passed).not.toContain('e-1');
  });

  it('renews its calendar link', () => {
    const agenda = opened();
    agenda.pullDomainEvents();
    agenda.renewLink({ calendarSecret: 's2', at });
    expect(agenda.toSnapshot().calendarSecret).toBe('s2');
    expect(agenda.pullDomainEvents().map(e => e.constructor)).toEqual([AgendaCalendarLinkRenewedEvent]);
  });

  it('rebuilds from storage recording nothing, and throws on corrupted data', () => {
    const snapshot = opened().toSnapshot();
    expect(Agenda.fromSnapshot(snapshot).pullDomainEvents()).toEqual([]);
    expect(() => Agenda.fromSnapshot({ ...snapshot, entries: null as never })).toThrow();
  });
});

describe('A calendar (ADR 193)', () => {
  it('shows the entries and the trips, flags what overlaps and tells booked from planned', () => {
    const agenda = opened();
    agenda.keep({ entry: { title: 'Concert', day: '2027-03-06', time: '20:00', duration: 120 }, at });
    agenda.keep({ entry: { title: 'Dîner', day: '2027-03-06', time: '21:00', reservation: 'booked' }, at });
    agenda.keep({ entry: { title: 'Avant', day: '2027-02-01' }, at });
    const trip = Trip.plan({
      ownerId: 'ana',
      name: 'Rochelle',
      stages: [{ place: { name: 'La Rochelle' }, checkIn: '2027-03-05', checkOut: '2027-03-08' }],
      invitation: 'i',
      calendarSecret: 'c',
      at,
    }).data!;
    trip.addVisits({ by: 'ana', visits: [{ title: 'Aquarium', day: '2027-03-06', time: '22:30' }], at });

    const items = agendaItems(agenda.toSnapshot(), [trip.toSnapshot()], '2027-03-01', null);
    expect(items.map(i => [i.origin, i.title, i.booked])).toEqual([
      ['stage', 'La Rochelle', false],
      ['entry', 'Concert', false],
      ['entry', 'Dîner', true],
      ['visit', 'Aquarium', false],
    ]);
    const [, concert, dinner, aquarium] = items;
    expect(concert.overlaps).toEqual([dinner.id]);
    expect(dinner.overlaps).toEqual([concert.id]);
    expect(aquarium.overlaps).toEqual([]);
    expect(aquarium).toMatchObject({ tripName: 'Rochelle' });
  });
});
