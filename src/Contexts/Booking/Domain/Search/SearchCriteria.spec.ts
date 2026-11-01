import { SearchCriteria } from '@Contexts/Booking/Domain/Search/SearchCriteria';

describe('SearchCriteria', () => {
  it('needs only a city, and counts one guest when none is given', () => {
    const criteria = SearchCriteria.create({ city: '  Lisbon ' });
    expect(criteria.isSuccess() && [criteria.data.city, criteria.data.guests, criteria.data.stay]).toEqual([
      'Lisbon',
      1,
      null,
    ]);
  });

  it('makes a stay the nights from the check-in to the night before the check-out', () => {
    const criteria = SearchCriteria.create({
      city: 'Lisbon',
      checkIn: '2026-02-27',
      checkOut: '2026-03-02',
      guests: 2,
    });
    expect(criteria.isSuccess() && criteria.data.stay?.nights).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
  });

  it.each([
    [{}, 'MissingCity'],
    [{ city: '   ' }, 'MissingCity'],
    [{ city: 'Lisbon', checkIn: '2026-03-01' }, 'IncompleteStay'],
    [{ city: 'Lisbon', checkOut: '2026-03-01' }, 'IncompleteStay'],
    [{ city: 'Lisbon', checkIn: '2026-03-01', checkOut: '2026-03-01' }, 'EmptyStay'],
    [{ city: 'Lisbon', checkIn: '2026-03-02', checkOut: '2026-03-01' }, 'EmptyStay'],
    [{ city: 'Lisbon', checkIn: '2026-02-30', checkOut: '2026-03-02' }, 'InvalidDate'],
    [{ city: 'Lisbon', checkIn: 'tomorrow', checkOut: '2026-03-02' }, 'InvalidDate'],
    [{ city: 'Lisbon', guests: 0 }, 'InvalidGuests'],
    [{ city: 'Lisbon', guests: 1.5 }, 'InvalidGuests'],
  ])('refuses %j as %s', (request, type) => {
    const criteria = SearchCriteria.create(request);
    expect(criteria.isFailure() && criteria.error.type).toBe(type);
  });
});
