import { kilometresApart, proposedDay, visitKindOf } from './LocalEvents';

/** Events around a stage (ADR 189): the kind of visit an event becomes, the day it is proposed on, how far it is. */
describe('LocalEvents', () => {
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
});
