import { TripSnapshot } from '@Contexts/Trips/Domain/Trip/DTOs';
import { TripCalendarSource } from '@Contexts/Trips/Domain/Trip/ReadModels';

import { AgendaSnapshot } from './DTOs';
import { AgendaItemView, AgendaTripView } from './ReadModels';

/** Minutes from midnight of a time HH:MM. */
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/**
 * A person's calendar (ADR 193): their own entries and, read-only, the stages and the visits of their trips, from `from` to `to`
 * (null: to the end), by day and time. Two things at a time on the same day overlap when their times cross (an hour when no
 * duration is given); a thing with no time, or a stage, overlaps nothing.
 */
export function agendaItems(
  agenda: AgendaSnapshot | null,
  trips: TripSnapshot[],
  from: string,
  to: string | null,
): AgendaItemView[] {
  const within = (day: string, endDay: string | null) => (endDay ?? day) >= from && (to === null || day <= to);
  const items: AgendaItemView[] = [];
  for (const entry of agenda?.entries ?? []) {
    items.push({
      id: entry.id,
      origin: 'entry',
      tripId: null,
      tripName: null,
      title: entry.title,
      kind: entry.kind,
      day: entry.day,
      endDay: null,
      time: entry.time,
      duration: entry.duration,
      place: entry.place,
      note: entry.note,
      url: entry.url,
      reservation: entry.reservation,
      reservationRef: entry.reservationRef,
      window: entry.window ?? null,
      booked: entry.reservation === 'booked',
      source: entry.source,
      overlaps: [],
      guide: null,
    });
  }
  for (const trip of trips) {
    for (const stage of trip.stages) {
      const booked = (stage.bookingId !== null && !stage.bookingCancelled) || stage.bookedElsewhere !== null;
      items.push({
        id: stage.id,
        origin: 'stage',
        tripId: trip.id,
        tripName: trip.name,
        title: stage.place.name,
        kind: 'stage',
        day: stage.checkIn,
        endDay: stage.checkOut,
        time: null,
        duration: null,
        place: stage.place,
        note: null,
        url: null,
        reservation: booked ? 'booked' : 'needed',
        reservationRef: stage.bookedElsewhere?.reference ?? null,
        window: null,
        booked,
        source: null,
        overlaps: [],
        guide: null,
      });
    }
    for (const visit of trip.visits) {
      items.push({
        id: visit.id,
        origin: 'visit',
        tripId: trip.id,
        tripName: trip.name,
        title: visit.title,
        kind: visit.kind,
        day: visit.day,
        endDay: null,
        time: visit.time,
        duration: visit.duration,
        place: visit.place,
        note: visit.note,
        url: visit.url,
        reservation: visit.reservation,
        reservationRef: visit.reservationRef,
        window: visit.window ?? null,
        booked: visit.reservation === 'booked',
        source: null,
        overlaps: [],
        guide: null,
      });
    }
  }
  const shown = items.filter(item => within(item.day, item.endDay));
  const timed = shown.filter(item => item.time !== null && item.origin !== 'stage');
  for (const item of timed) {
    const start = minutes(item.time as string);
    const end = start + (item.duration ?? 60);
    item.overlaps = timed
      .filter(other => other !== item && other.day === item.day)
      .filter(other => {
        const otherStart = minutes(other.time as string);
        return otherStart < end && start < otherStart + (other.duration ?? 60);
      })
      .map(other => other.id);
  }
  const key = (item: AgendaItemView) =>
    `${item.day} ${item.origin === 'stage' ? '00:00' : (item.time ?? '99:99')} ${item.origin === 'stage' ? 0 : 1}`;
  return shown.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/** The trips an entry may be attached to: those not over on `today`. */
export function agendaTrips(trips: TripSnapshot[], today: string): AgendaTripView[] {
  return trips.filter(t => t.to >= today).map(t => ({ id: t.id, name: t.name, from: t.from, to: t.to }));
}

/** What a person's calendar link shows (ADR 193): their entries, and the stages and visits of their trips, under one name. */
export function agendaCalendarSource(agenda: AgendaSnapshot, trips: TripSnapshot[]): TripCalendarSource {
  return {
    id: agenda.id,
    name: 'Akoste',
    stages: trips.flatMap(t => t.stages),
    visits: [...agenda.entries.map(entry => ({ ...entry, addedBy: agenda.ownerId })), ...trips.flatMap(t => t.visits)],
  };
}
