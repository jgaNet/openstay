import { JourneyDates } from './JourneyDates';

const typeOf = (result: { error?: unknown }) => (result.error as { type?: string } | undefined)?.type;

describe('JourneyDates', () => {
  it('keeps two real days, the departure after the arrival', () => {
    expect(JourneyDates.create({ checkIn: '2027-07-10', checkOut: '2027-07-13' }).data?.value).toEqual({
      checkIn: '2027-07-10',
      checkOut: '2027-07-13',
    });
  });

  it('refuses InvalidJourneyDates a departure on or before the arrival, and a day that is not one', () => {
    expect(typeOf(JourneyDates.create({ checkIn: '2027-07-10', checkOut: '2027-07-10' }))).toBe('InvalidJourneyDates');
    expect(typeOf(JourneyDates.create({ checkIn: '2027-07-10', checkOut: '2027-07-09' }))).toBe('InvalidJourneyDates');
    expect(typeOf(JourneyDates.create({ checkIn: '2027-02-30', checkOut: '2027-03-02' }))).toBe('InvalidJourneyDates');
    expect(typeOf(JourneyDates.create({ checkIn: '10/07/2027', checkOut: '2027-07-13' }))).toBe('InvalidJourneyDates');
  });

  it('is equal to the same two days, and to no others', () => {
    const dates = JourneyDates.create({ checkIn: '2027-07-10', checkOut: '2027-07-13' }).data!;
    expect(dates.equals(JourneyDates.create({ checkIn: '2027-07-10', checkOut: '2027-07-13' }).data!)).toBe(true);
    expect(dates.equals(JourneyDates.create({ checkIn: '2027-07-10', checkOut: '2027-07-14' }).data!)).toBe(false);
  });
});
