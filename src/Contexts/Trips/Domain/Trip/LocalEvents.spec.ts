import {
  daysBetween,
  kilometresApart,
  openingOn,
  proposedDay,
  sightKindOf,
  tidyTitle,
  visitKindOf,
} from './LocalEvents';

/** Events around a stage (ADR 189): the kind of visit an event becomes, the day it is proposed on, how far it is. */
describe('LocalEvents', () => {
  it('writes a name given in capitals as a person writes it, and keeps any other as it is (ADR 190)', () => {
    expect(tidyTitle('COL DE PEYRESOURDE')).toBe('Col de Peyresourde');
    expect(tidyTitle("LAC D'OÔ")).toBe("Lac d'Oô");
    expect(tidyTitle("L'ÎLE-ROUSSE ET LA CÔTE")).toBe("L'Île-Rousse et la Côte");
    expect(tidyTitle('  Musée des Confluences ')).toBe('Musée des Confluences');
    expect(tidyTitle('BALNÉA')).toBe('Balnéa');
    expect(tidyTitle('A75')).toBe('A75');
  });

  it('reads the kind of visit from the source’s classes, an activity when none is known', () => {
    expect(visitKindOf(['EntertainmentAndEvent', 'Concert'])).toBe('culture');
    expect(visitKindOf(['Market'])).toBe('shopping');
    expect(visitKindOf(['GastronomicEvent', 'CulturalEvent'])).toBe('meal');
    expect(visitKindOf(['SportsCompetition'])).toBe('activity');
    expect(visitKindOf(['NatureEvent'])).toBe('nature');
    expect(visitKindOf(['WalkingTour'])).toBe('walk');
    expect(visitKindOf(['EntertainmentAndEvent'])).toBe('activity');
    expect(visitKindOf([])).toBe('activity');
  });

  it('proposes an event on its first day, or on the first day of the stay when it began before', () => {
    expect(proposedDay('2027-07-03', '2027-07-01')).toBe('2027-07-03');
    expect(proposedDay('2027-06-20', '2027-07-01')).toBe('2027-07-01');
  });

  it('measures the distance along the Earth’s surface, to one decimal', () => {
    expect(kilometresApart({ lat: 48.8566, lng: 2.3522 }, { lat: 48.8566, lng: 2.3522 })).toBe(0);
    expect(kilometresApart({ lat: 48.8566, lng: 2.3522 }, { lat: 45.764, lng: 4.8357 })).toBeCloseTo(391.5, 0);
  });

  it('reads the kind of visit of a place: a meal where one eats, nature, an activity, culture otherwise', () => {
    expect(sightKindOf(['PlaceOfInterest', 'FoodEstablishment', 'Restaurant'])).toBe('meal');
    expect(sightKindOf(['NaturalHeritage', 'CulturalSite'])).toBe('nature');
    expect(sightKindOf(['ZooAnimalPark'])).toBe('activity');
    expect(sightKindOf(['CulturalSite', 'Museum'])).toBe('culture');
  });

  it('says whether a place is open on a day, by its periods, its days of the week and its hours', () => {
    // 2027-07-05 is a Monday, 2027-07-06 a Tuesday.
    const hours = [
      { from: '2027-04-01', through: '2027-09-30', weekdays: [2, 3, 4, 5, 6, 0], opens: '10:00', closes: '18:00' },
      { from: '2027-07-01', through: '2027-08-31', weekdays: [6], opens: '09:00', closes: '22:00' },
    ];
    expect(openingOn(hours, '2027-07-05')).toEqual({ open: false, opens: null, closes: null });
    expect(openingOn(hours, '2027-07-06')).toEqual({ open: true, opens: '10:00', closes: '18:00' });
    expect(openingOn(hours, '2027-07-10')).toEqual({ open: true, opens: '09:00', closes: '22:00' });
    expect(openingOn(hours, '2027-10-02')).toEqual({ open: false, opens: null, closes: null });
    expect(openingOn([{ from: null, through: null, weekdays: [], opens: null, closes: null }], '2027-10-02')).toEqual({
      open: true,
      opens: null,
      closes: null,
    });
    expect(openingOn([], '2027-07-05')).toBeNull();
  });

  it('counts the days from one to another, both included', () => {
    expect(daysBetween('2027-06-29', '2027-07-02')).toEqual(['2027-06-29', '2027-06-30', '2027-07-01', '2027-07-02']);
    expect(daysBetween('2027-07-02', '2027-07-01')).toEqual([]);
  });
});
