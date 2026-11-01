import { StaySearch } from '@Contexts/Booking/Domain/Search/StaySearch';

const reason = (result: ReturnType<typeof StaySearch.from>) => {
  if (result.isSuccess()) throw new Error('Expected a refusal');
  return result.error.type;
};

describe('StaySearch', () => {
  it('is a city alone, for one guest, with no stay', () => {
    const result = StaySearch.from({ city: 'Lisbon' });
    expect(result.isSuccess()).toBe(true);
    if (result.isSuccess()) {
      expect(result.data.city).toBe('Lisbon');
      expect(result.data.guests).toBe(1);
      expect(result.data.stay).toBeUndefined();
    }
  });

  it('counts the nights from the check-in up to the night before the check-out', () => {
    const result = StaySearch.from({ city: 'Lisbon', checkIn: '2027-03-01', checkOut: '2027-03-04', guests: 2 });
    if (result.isFailure()) throw new Error(result.error.type);
    expect(result.data.stay).toEqual({ checkIn: '2027-03-01', checkOut: '2027-03-04', nights: 3 });
    expect(result.data.guests).toBe(2);
  });

  it('takes a stay of one night across a month end and a leap day', () => {
    const result = StaySearch.from({ city: 'Porto', checkIn: '2028-02-28', checkOut: '2028-02-29' });
    if (result.isFailure()) throw new Error(result.error.type);
    expect(result.data.stay?.nights).toBe(1);
  });

  it('matches the city whatever its case, and ignores spaces around it', () => {
    const result = StaySearch.from({ city: '  LISBON ' });
    if (result.isFailure()) throw new Error(result.error.type);
    expect(result.data.city).toBe('LISBON');
  });

  it('refuses a search with neither a city nor an area', () => {
    expect(reason(StaySearch.from({}))).toBe('PlaceMissing');
    expect(reason(StaySearch.from({ city: '   ' }))).toBe('PlaceMissing');
  });

  it('is an area alone, with no city, when the box is given and no city', () => {
    const result = StaySearch.from({ south: '38.7', west: '-9.2', north: '38.8', east: '-9.1' });
    if (result.isFailure()) throw new Error(result.error.type);
    expect(result.data.city).toBeUndefined();
    expect(result.data.area).toEqual({ south: 38.7, west: -9.2, north: 38.8, east: -9.1 });
  });

  it('is a city with an area when both are given', () => {
    const result = StaySearch.from({ city: 'Lisbon', south: '38.7', west: '-9.2', north: '38.8', east: '-9.1' });
    if (result.isFailure()) throw new Error(result.error.type);
    expect(result.data.city).toBe('Lisbon');
    expect(result.data.area).toEqual({ south: 38.7, west: -9.2, north: 38.8, east: -9.1 });
  });

  it('refuses an area that makes no sense, whether or not a city is named', () => {
    const box = { south: '38.7', west: '-9.2', north: '38.8', east: '-9.1' };
    expect(reason(StaySearch.from({ ...box, east: undefined }))).toBe('AreaEdgesIncomplete');
    expect(reason(StaySearch.from({ city: 'Lisbon', ...box, south: '39' }))).toBe('AreaInverted');
    expect(reason(StaySearch.from({ ...box, north: 'x' }))).toBe('CoordinateNotANumber');
  });

  it('refuses a check-in without a check-out, and the reverse', () => {
    expect(reason(StaySearch.from({ city: 'Lisbon', checkIn: '2027-03-01' }))).toBe('StayDatesIncomplete');
    expect(reason(StaySearch.from({ city: 'Lisbon', checkOut: '2027-03-04' }))).toBe('StayDatesIncomplete');
  });

  it('refuses a check-out on or before the check-in', () => {
    expect(reason(StaySearch.from({ city: 'Lisbon', checkIn: '2027-03-04', checkOut: '2027-03-04' }))).toBe(
      'StayHasNoNight',
    );
    expect(reason(StaySearch.from({ city: 'Lisbon', checkIn: '2027-03-04', checkOut: '2027-03-01' }))).toBe(
      'StayHasNoNight',
    );
  });

  it('refuses a date that is not a real day', () => {
    expect(reason(StaySearch.from({ city: 'Lisbon', checkIn: '2027-02-30', checkOut: '2027-03-02' }))).toBe(
      'StayDateInvalid',
    );
    expect(reason(StaySearch.from({ city: 'Lisbon', checkIn: '01/03/2027', checkOut: '2027-03-02' }))).toBe(
      'StayDateInvalid',
    );
  });

  it('refuses fewer than one guest, and a guest count that is not whole', () => {
    expect(reason(StaySearch.from({ city: 'Lisbon', guests: 0 }))).toBe('GuestsOutOfRange');
    expect(reason(StaySearch.from({ city: 'Lisbon', guests: -2 }))).toBe('GuestsOutOfRange');
    expect(reason(StaySearch.from({ city: 'Lisbon', guests: 1.5 }))).toBe('GuestsOutOfRange');
    expect(reason(StaySearch.from({ city: 'Lisbon', guests: Number.NaN }))).toBe('GuestsOutOfRange');
  });
});
