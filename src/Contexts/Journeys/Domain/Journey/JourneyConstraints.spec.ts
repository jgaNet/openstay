import { JourneyConstraints } from './JourneyConstraints';

const typeOf = (result: { error?: unknown }) => (result.error as { type?: string } | undefined)?.type;

const given = () =>
  JourneyConstraints.create({
    place: { label: 'Biarritz' },
    dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' },
    party: { adults: 2 },
  }).data!;

describe('JourneyConstraints', () => {
  it('keeps the parts given, each missing until it is', () => {
    expect(JourneyConstraints.create({}).data?.toValue()).toEqual({
      place: null,
      dates: null,
      party: null,
      budget: null,
    });
    expect(given().toValue()).toEqual({
      place: { label: 'Biarritz', latitude: null, longitude: null },
      dates: { checkIn: '2027-07-10', checkOut: '2027-07-13' },
      party: { adults: 2, children: 0 },
      budget: null,
    });
  });

  it('replaces a part a change sends, clears one it sends as null, and keeps the others', () => {
    const changed = given().with({
      party: { adults: 3, children: 1 },
      dates: null,
      budget: { amount: 900, currency: 'EUR' },
    });
    expect(changed.data?.toValue()).toEqual({
      place: { label: 'Biarritz', latitude: null, longitude: null },
      dates: null,
      party: { adults: 3, children: 1 },
      budget: { amount: 900, currency: 'EUR', basis: null, feesIncluded: null },
    });
  });

  it('refuses the change by the rule of the part it breaks', () => {
    expect(typeOf(given().with({ dates: { checkIn: '2027-07-13', checkOut: '2027-07-10' } }))).toBe(
      'InvalidJourneyDates',
    );
    expect(typeOf(JourneyConstraints.create({ party: { adults: 0 } }))).toBe('InvalidJourneyParty');
  });

  it('is equal to the same constraints, part for part, and to no others', () => {
    expect(given().equals(given().with({}).data!)).toBe(true);
    expect(given().equals(given().with({ place: { label: 'Bayonne' } }).data!)).toBe(false);
    expect(given().equals(given().with({ party: null }).data!)).toBe(false);
  });

  it('rebuilds stored constraints, and throws on corrupted ones', () => {
    expect(JourneyConstraints.fromValue(given().toValue()).equals(given())).toBe(true);
    expect(() =>
      JourneyConstraints.fromValue({ place: null, dates: null, party: { adults: 0, children: 0 }, budget: null }),
    ).toThrow('Corrupted journey constraints');
  });
});
