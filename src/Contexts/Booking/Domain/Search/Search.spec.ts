import { Search } from './Search';

describe('Search', () => {
  it('names a city, one guest and no stay when only a city is given', () => {
    const search = Search.create({ city: '  Lisbon ' });
    expect(search.isFailure()).toBe(false);
    if (search.isFailure()) return;
    expect(search.data.value).toEqual({ city: 'Lisbon', stay: null, guests: 1 });
  });

  it('counts the nights from the check-in to the night before the check-out', () => {
    const search = Search.create({ city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 2 });
    if (search.isFailure()) throw new Error('expected a search');
    expect(search.data.value.stay).toEqual({
      checkIn: new Date('2027-03-01T00:00:00Z'),
      checkOut: new Date('2027-03-04T00:00:00Z'),
      nights: 3,
    });
    expect(search.data.value.guests).toBe(2);
  });

  it.each([
    ['no city', { city: '   ' }, 'SearchNeedsCity'],
    ['a check-in without a check-out', { city: 'Lisbon', checkIn: '2027-03-01' }, 'DatesNotPaired'],
    ['a check-out without a check-in', { city: 'Lisbon', checkOut: '2027-03-02' }, 'DatesNotPaired'],
    ['a check-out on the check-in', { city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-01' }, 'NoNight'],
    ['a check-out before the check-in', { city: 'Lisbon', checkIn: '2027-03-05', checkOut: '2027-03-01' }, 'NoNight'],
    [
      'a day the calendar does not have',
      { city: 'Lisbon', checkIn: '2027-02-30', checkOut: '2027-03-01' },
      'InvalidDate',
    ],
    ['a day not written YYYY-MM-DD', { city: 'Lisbon', checkIn: '01/03/2027', checkOut: '2027-03-02' }, 'InvalidDate'],
    ['zero guests', { city: 'Lisbon', guests: 0 }, 'InvalidGuests'],
    ['a fraction of a guest', { city: 'Lisbon', guests: 1.5 }, 'InvalidGuests'],
    ['guests that are not a number', { city: 'Lisbon', guests: Number.NaN }, 'InvalidGuests'],
  ])('refuses %s', (_, raw, type) => {
    const search = Search.create(raw);
    expect(search.isFailure()).toBe(true);
    if (search.isFailure()) expect(search.error.type).toBe(type);
  });
});
