import { ListingDescription, ListingFields } from '@Contexts/Listings/Domain/Listing/ListingDescription';

const valid: ListingFields = {
  title: 'Canal-side loft',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 0,
  cancellationPolicy: 'flexible',
};

/** The description of the valid fields, with some changed: a fixture that must be accepted. */
function described(changes: Partial<ListingFields> = {}): ListingDescription {
  const description = ListingDescription.create({ ...valid, ...changes });
  if (description.isFailure()) throw new Error(`the fixture is valid: ${description.error.type}`);
  return description.data;
}

describe('ListingDescription', () => {
  it('accepts the fields as given, keeping the title and the city without their surrounding spaces', () => {
    const description = described({ title: '  Loft  ', city: ' Lisbon ' });

    expect(description.details).toEqual({ ...valid, title: 'Loft', city: 'Lisbon' });
  });

  it('accepts the bounds: a title of 100 characters, a capacity of 1 and of 16, a price of 100 cents, a fee of 0', () => {
    const bounds = [
      { title: 'x'.repeat(100) },
      { capacity: 1 },
      { capacity: 16 },
      { nightlyPrice: 100 },
      { cleaningFee: 0 },
    ];

    for (const change of bounds) {
      expect(ListingDescription.create({ ...valid, ...change }).isSuccess()).toBe(true);
    }
  });

  it.each([
    ['a title of only spaces', { title: '   ' }, 'InvalidTitle'],
    ['a title of 101 characters', { title: 'x'.repeat(101) }, 'InvalidTitle'],
    ['a blank city', { city: '  ' }, 'BlankCity'],
    ['a capacity of 0', { capacity: 0 }, 'InvalidCapacity'],
    ['a capacity of 17', { capacity: 17 }, 'InvalidCapacity'],
    ['a capacity that is not whole', { capacity: 2.5 }, 'InvalidCapacity'],
    ['a nightly price of 99 cents', { nightlyPrice: 99 }, 'InvalidNightlyPrice'],
    ['a nightly price in fractions of a cent', { nightlyPrice: 100.5 }, 'InvalidNightlyPrice'],
    ['a negative cleaning fee', { cleaningFee: -1 }, 'InvalidCleaningFee'],
    ['a cleaning fee in fractions of a cent', { cleaningFee: 0.5 }, 'InvalidCleaningFee'],
    ['a policy that does not exist', { cancellationPolicy: 'lenient' }, 'UnknownCancellationPolicy'],
  ])('refuses %s', (_, change, type) => {
    const description = ListingDescription.create({ ...valid, ...change });

    expect(description.isFailure() && description.error.type).toBe(type);
  });

  it('is equal to another description with the same fields, and to no other', () => {
    const a = described();

    expect(a.equals(described())).toBe(true);
    expect(a.equals(described({ city: 'Porto' }))).toBe(false);
  });
});
