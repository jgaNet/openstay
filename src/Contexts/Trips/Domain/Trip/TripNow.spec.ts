import { TripStage, TripVisit } from './DTOs';
import { phaseOf, problemsFrom, stageAfter, stageLeftOn, stageOfNight, visitsOn } from './TripNow';

/** A trip now (storm trips, ADR 188): where a day falls, tonight's stage, the day's visits, and what is left to settle from it. */
const stage = (id: string, checkIn: string, checkOut: string, more: Partial<TripStage> = {}): TripStage => ({
  id,
  place: { name: id, lat: null, lng: null },
  checkIn,
  checkOut,
  bookingId: null,
  bookingCancelled: false,
  bookedElsewhere: null,
  addedBy: 'me',
  ...more,
});
const visit = (id: string, day: string, more: Partial<TripVisit> = {}): TripVisit => ({
  id,
  title: id,
  kind: 'other',
  day,
  time: null,
  duration: null,
  place: null,
  note: null,
  url: null,
  reservation: 'none',
  reservationRef: null,
  addedBy: 'me',
  ...more,
});

describe('A trip now', () => {
  const stages = [
    stage('Lyon', '2027-07-01', '2027-07-03', { bookingId: 'b1' }),
    stage('Annecy', '2027-07-03', '2027-07-05', { bookingId: 'b2' }),
    stage('Chamonix', '2027-07-06', '2027-07-08'),
  ];

  it('says where a day falls, which stage holds its night, which comes next, and the day’s visits by time', () => {
    const trip = { from: '2027-07-01', to: '2027-07-08' };
    expect([phaseOf(trip, '2027-06-30'), phaseOf(trip, '2027-07-08'), phaseOf(trip, '2027-07-09')]).toEqual([
      'before',
      'during',
      'after',
    ]);
    expect(stageOfNight(stages, '2027-07-03')?.id).toBe('Annecy');
    expect(stageOfNight(stages, '2027-07-05')).toBeNull();
    expect(stageAfter(stages, '2027-07-03')?.id).toBe('Chamonix');
    // The day Lyon is left is the day Annecy is reached; a day no stage ends on leaves none.
    expect(stageLeftOn(stages, '2027-07-03')?.id).toBe('Lyon');
    expect(stageLeftOn(stages, '2027-07-04')).toBeNull();
    const visits = [
      visit('late', '2027-07-02', { time: '18:00' }),
      visit('any', '2027-07-02'),
      visit('early', '2027-07-02', { time: '09:00' }),
    ];
    expect(visitsOn(visits, '2027-07-02').map(v => v.id)).toEqual(['early', 'late', 'any']);
  });

  it('lists what is left to settle from a day on, by day; nothing of what is past or booked', () => {
    const statuses: Record<string, string> = { b1: 'confirmed', b2: 'requested' };
    const trip = {
      from: '2027-07-01',
      to: '2027-07-08',
      stages,
      visits: [
        visit('Past table', '2027-07-01', { reservation: 'needed' }),
        visit('Table', '2027-07-04', { reservation: 'needed', time: '20:00' }),
        visit('Booked', '2027-07-04', { reservation: 'booked' }),
      ],
    };
    expect(problemsFrom(trip, '2027-07-02', id => statuses[id] ?? null)).toEqual([
      { kind: 'bookingAwaitingHost', day: '2027-07-03', stageId: 'Annecy', place: 'Annecy', bookingId: 'b2' },
      { kind: 'visitToBook', day: '2027-07-04', visitId: 'Table', title: 'Table', time: '20:00' },
      { kind: 'nightsWithoutStage', day: '2027-07-05', days: ['2027-07-05'] },
      { kind: 'stageNotBooked', day: '2027-07-06', stageId: 'Chamonix', place: 'Chamonix' },
    ]);
    // Before the trip, the whole of it; a booking cancelled, or declined, is told; a stage booked elsewhere is not.
    const cancelled = {
      ...trip,
      stages: [
        stages[0],
        { ...stages[1], bookingCancelled: true },
        { ...stages[2], bookedElsewhere: { name: null, address: null, reference: null } },
      ],
    };
    expect(
      problemsFrom(cancelled, '2027-06-20', id => (id === 'b1' ? 'declined' : null)).map(p => [p.kind, p.day]),
    ).toEqual([
      ['bookingCancelled', '2027-07-01'],
      ['visitToBook', '2027-07-01'],
      ['bookingCancelled', '2027-07-03'],
      ['visitToBook', '2027-07-04'],
      ['nightsWithoutStage', '2027-07-05'],
    ]);
  });
});
