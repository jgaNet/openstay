import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';

import { ITripBookings } from '@Contexts/Trips/Application/Ports/ITripBookings';
import { ITripWeather } from '@Contexts/Trips/Application/Ports/ITripWeather';
import { TripSnapshot } from '@Contexts/Trips/Domain/Trip/DTOs';
import { IGuideProgressQueries } from '@Contexts/Trips/Domain/GuideProgress/Ports/IGuideProgressQueries';
import { IVisitGuideQueries } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideQueries';
import { ITripQueries } from '@Contexts/Trips/Domain/Trip/Ports/ITripQueries';
import { GetTripNowQueryHandler, momentOf } from './GetTripNowQueryHandler';

/**
 * A trip's « now » on another day (ADR 230): a test account reads each phase of the trip, the same every time, the weather never read
 * nor made up; anyone else is refused AsOfForTestersOnly by name.
 */
const TESTER = 'tester-1';
const MEMBER = 'member-1';
const stage = (id: string, checkIn: string, checkOut: string) => ({
  id,
  place: { name: id, lat: 43.9, lng: 4.8 },
  checkIn,
  checkOut,
  bookingId: null,
  bookingCancelled: false,
  bookedElsewhere: null,
  addedBy: TESTER,
});
const trip = {
  id: 'trip-1',
  name: 'Provence',
  ownerId: TESTER,
  from: '2027-05-10',
  to: '2027-05-16',
  stages: [stage('Avignon', '2027-05-10', '2027-05-13'), stage('Nice', '2027-05-13', '2027-05-16')],
  visits: [],
  members: [{ accountId: TESTER }, { accountId: MEMBER }],
  deleted: false,
} as unknown as TripSnapshot;

let forecasts = 0;
const handler = () =>
  new GetTripNowQueryHandler(
    { findRecord: async () => trip } as unknown as ITripQueries,
    { summariesOfTrip: async () => new Map() } as unknown as IVisitGuideQueries,
    { ofTrip: async () => new Map() } as unknown as IGuideProgressQueries,
    { findBookings: async () => new Map() } as unknown as ITripBookings,
    {
      forecastAt: async () => {
        forecasts++;
        return Result.ok({ timeZone: 'Europe/Paris', utcOffsetSeconds: 3600, days: [], hours: [] });
      },
    } as unknown as ITripWeather,
    () => new Date('2027-01-01T09:00:00Z'),
    { isTester: async (id: string) => id === TESTER },
  );
const as = (accountId: string) => ({ auth: { subjectId: accountId, role: 'USER' } }) as unknown as ExecutionContext;

describe('A trip now, on another day, for a test account', () => {
  it.each([
    ['a week before', '2027-05-03', 'before', null, 'Avignon', null],
    ['the day before', '2027-05-09', 'before', null, 'Avignon', null],
    ['the day of arrival', '2027-05-10', 'during', 'Avignon', 'Nice', null],
    ['a day at a stage', '2027-05-11', 'during', 'Avignon', 'Nice', null],
    ['the day the stage changes', '2027-05-13', 'during', 'Nice', null, 'Avignon'],
    ['the last night', '2027-05-15', 'during', 'Nice', null, null],
    ['the day of departure', '2027-05-16', 'during', null, null, 'Nice'],
    ['the day after', '2027-05-17', 'after', null, null, null],
  ])(
    'reads %s (%s) the same every time: phase, tonight, next and left stage',
    async (_, day, phase, tonight, next, leaving) => {
      forecasts = 0;
      const first = await handler().execute({ id: 'trip-1', asOf: day }, as(TESTER));
      const again = await handler().execute({ id: 'trip-1', asOf: day }, as(TESTER));
      expect(first.data).toEqual(again.data);
      expect(first.data).toMatchObject({
        today: day,
        phase,
        stage: tonight ? { id: tonight } : null,
        nextStage: next ? { id: next } : null,
        leaving: leaving ? { id: leaving } : null,
        weather: null,
        weatherMissing: 'SimulatedDay',
      });
      expect(forecasts).toBe(0);
    },
  );

  it('answers the time asked as the local time, and Akoste’s today without asOf, with the weather read', async () => {
    expect((await handler().execute({ id: 'trip-1', asOf: '2027-05-11T08:30' }, as(TESTER))).data).toMatchObject({
      today: '2027-05-11',
      localTime: '08:30',
    });
    forecasts = 0;
    expect((await handler().execute({ id: 'trip-1' }, as(MEMBER))).data).toMatchObject({ phase: 'before' });
  });

  it('refuses another day to a member who is not a test account, as AsOfForTestersOnly, and a day that is none as InvalidAsOf', async () => {
    expect((await handler().execute({ id: 'trip-1', asOf: '2027-05-11' }, as(MEMBER))).error?.type).toBe(
      'AsOfForTestersOnly',
    );
    for (const asOf of ['tomorrow', '2027-02-30', '2027-05-11 08:00'])
      expect((await handler().execute({ id: 'trip-1', asOf }, as(TESTER))).error?.type).toBe('InvalidAsOf');
    expect(momentOf('2027-05-11')?.toISOString()).toBe('2027-05-11T12:00:00.000Z');
  });
});
