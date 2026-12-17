import { Id } from '@Architecture/Domain';

import { Experience } from './Experience';
import { checkBestTimes, checkOpeningHours } from './OpeningHoursRules';
import { ExperienceActor, Permission } from './Organiser';

const NOW = new Date('2026-12-16T10:00:00.000Z');
const typeOf = (error: unknown) => (error as { type?: string }).type;
const recorded = (experience: Experience) => experience.pullDomainEvents().map(event => event.constructor.name);
const account = (id: string, permission: Permission | null = null): ExperienceActor => ({ id: new Id(id), permission });

function drafted(): Experience {
  const experience = Experience.draft({ by: account('alice'), organisationId: null, at: NOW }).data as Experience;
  experience.pullDomainEvents();
  return experience;
}

const week = {
  mon: [
    { from: '14:00', to: '18:00' },
    { from: '09:00', to: '12:00' },
  ],
  sat: [{ from: '10:00', to: '24:00' }],
};

describe('The opening hours of an experience (the experience-catalog storm)', () => {
  it('takes ranges by day of the week, kept in the order of the day, and closed dates in the order of the calendar', () => {
    const hours = checkOpeningHours({ week, closedDates: ['2026-12-25', '2026-12-24'] });
    expect(hours.data).toEqual({
      week: {
        mon: [
          { from: '09:00', to: '12:00' },
          { from: '14:00', to: '18:00' },
        ],
        tue: [],
        wed: [],
        thu: [],
        fri: [],
        sat: [{ from: '10:00', to: '24:00' }],
        sun: [],
      },
      closedDates: ['2026-12-24', '2026-12-25'],
    });
  });

  it('clears them with an empty week and no closed date', () => {
    expect(checkOpeningHours({ week: {}, closedDates: [] }).data).toBeNull();
    expect(checkOpeningHours({ week: { mon: [] } }).data).toBeNull();
  });

  it('refuses an unknown day, a wrong time, an end not after its start, a range past midnight and overlapping ranges (InvalidOpeningHours)', () => {
    for (const wrong of [
      { monday: [{ from: '09:00', to: '12:00' }] },
      { mon: [{ from: '9:00', to: '12:00' }] },
      { mon: [{ from: '12:00', to: '12:00' }] },
      { mon: [{ from: '22:00', to: '02:00' }] },
      { mon: [{ from: '22:00', to: '24:30' }] },
      { mon: [{ from: '24:00', to: '24:00' }] },
      {
        mon: [
          { from: '09:00', to: '12:00' },
          { from: '11:00', to: '13:00' },
        ],
      },
      { mon: Array.from({ length: 7 }, (_, hour) => ({ from: `0${hour}:00`, to: `0${hour}:30` })) },
      { mon: 'all day' },
      [],
    ]) {
      expect(typeOf(checkOpeningHours({ week: wrong, closedDates: [] }).error)).toBe('InvalidOpeningHours');
    }
    // Ranges that touch do not overlap.
    expect(
      checkOpeningHours({
        week: {
          mon: [
            { from: '09:00', to: '12:00' },
            { from: '12:00', to: '13:00' },
          ],
        },
      }).isSuccess(),
    ).toBe(true);
  });

  it('refuses closed dates with no range open (InvalidOpeningHours)', () => {
    expect(typeOf(checkOpeningHours({ week: {}, closedDates: ['2026-12-25'] }).error)).toBe('InvalidOpeningHours');
  });

  it('refuses a closed date that is no day, a day given twice and more than 366 (InvalidClosedDates)', () => {
    const many = Array.from({ length: 367 }, (_, day) =>
      new Date(Date.UTC(2027, 0, 1 + day)).toISOString().slice(0, 10),
    );
    for (const wrong of [['2026-02-30'], ['25/12/2026'], ['2026-12-25', '2026-12-25'], many, 'christmas']) {
      expect(typeOf(checkOpeningHours({ week, closedDates: wrong }).error)).toBe('InvalidClosedDates');
    }
    expect(checkOpeningHours({ week, closedDates: many.slice(0, 366) }).isSuccess()).toBe(true);
  });

  it('are set, replaced and cleared by its organiser, each recording OpeningHoursSet, whatever its status', () => {
    const experience = drafted();
    expect(experience.setOpeningHours(account('alice'), checkOpeningHours({ week }).data!, NOW).isSuccess()).toBe(true);
    expect(experience.toSnapshot().openingHours?.week.sat).toEqual([{ from: '10:00', to: '24:00' }]);
    expect(experience.setOpeningHours(account('alice'), null, NOW).isSuccess()).toBe(true);
    expect(experience.toSnapshot().openingHours).toBeNull();
    expect(recorded(experience)).toEqual(['OpeningHoursSetEvent', 'OpeningHoursSetEvent']);
  });

  it('are refused to anyone but its organiser (NotAnExperienceOrganiser)', () => {
    const experience = drafted();
    expect(typeOf(experience.setOpeningHours(account('bob'), null, NOW).error)).toBe('NotAnExperienceOrganiser');
    expect(typeOf(experience.setBestTimes(account('bob'), [], NOW).error)).toBe('NotAnExperienceOrganiser');
    expect(recorded(experience)).toEqual([]);
  });
});

describe('The best times to visit an experience (the experience-catalog storm)', () => {
  const times = [
    { from: '07:00', to: '09:00', crowd: 'quiet' },
    { months: [8, 7], from: '11:00', to: '16:00', crowd: 'busy' },
  ];

  it('take, for the whole year or for given months, a range of the day and the crowd its organiser expects', () => {
    expect(checkBestTimes(times).data).toEqual([
      { months: null, from: '07:00', to: '09:00', crowd: 'quiet' },
      { months: [7, 8], from: '11:00', to: '16:00', crowd: 'busy' },
    ]);
    expect(checkBestTimes([]).data).toEqual([]);
  });

  it('refuse a wrong month, a wrong range, an unknown crowd and more than 24 (InvalidBestTimes)', () => {
    for (const wrong of [
      [{ months: [13], from: '07:00', to: '09:00', crowd: 'quiet' }],
      [{ months: [], from: '07:00', to: '09:00', crowd: 'quiet' }],
      [{ months: [7, 7], from: '07:00', to: '09:00', crowd: 'quiet' }],
      [{ months: [1.5], from: '07:00', to: '09:00', crowd: 'quiet' }],
      [{ from: '09:00', to: '07:00', crowd: 'quiet' }],
      [{ from: '07:00', to: '09:00', crowd: 'empty' }],
      Array.from({ length: 25 }, () => times[0]),
      'mornings',
    ]) {
      expect(typeOf(checkBestTimes(wrong).error)).toBe('InvalidBestTimes');
    }
  });

  it('are set and cleared by its organiser, each recording BestTimesSet, and round-trip through the snapshot', () => {
    const experience = drafted();
    expect(experience.setBestTimes(account('alice'), checkBestTimes(times).data!, NOW).isSuccess()).toBe(true);
    expect(experience.setOpeningHours(account('alice'), checkOpeningHours({ week }).data!, NOW).isSuccess()).toBe(true);
    const snapshot = experience.toSnapshot();
    expect(Experience.fromSnapshot(snapshot).toSnapshot()).toEqual(snapshot);
    expect(() =>
      Experience.fromSnapshot({ ...snapshot, bestTimes: [{ ...snapshot.bestTimes[0], crowd: 'x' }] as never }),
    ).toThrow();
    expect(experience.setBestTimes(account('alice'), [], NOW).isSuccess()).toBe(true);
    expect(experience.toSnapshot().bestTimes).toEqual([]);
    expect(recorded(experience)).toEqual(['BestTimesSetEvent', 'OpeningHoursSetEvent', 'BestTimesSetEvent']);
  });
});
