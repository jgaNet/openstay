import { ListingDescription } from './ListingDescription';

const valid = {
  title: 'A flat by the harbour',
  city: 'Lisbon',
  capacity: 4,
  nightlyPrice: 12000,
  cleaningFee: 0,
  cancellationPolicy: 'moderate',
};

describe('ListingDescription', () => {
  it('accepts a description within every rule, and trims the title and the city', () => {
    const description = ListingDescription.create({ ...valid, title: '  A flat  ', city: ' Lisbon ' });

    expect(description.isSuccess()).toBe(true);
    expect(description.data?.value).toMatchObject({ title: 'A flat', city: 'Lisbon', capacity: 4 });
  });

  it('refuses a title that is empty, only spaces, or longer than 100 characters', () => {
    for (const title of ['', '   ', 'x'.repeat(101)]) {
      expect(ListingDescription.create({ ...valid, title }).isFailure()).toBe(true);
    }
    expect(ListingDescription.create({ ...valid, title: 'x'.repeat(100) }).isSuccess()).toBe(true);
  });

  it('refuses a blank city, a capacity outside 1 to 16, a price under 100 cents and a negative fee', () => {
    expect(ListingDescription.create({ ...valid, city: '  ' }).isFailure()).toBe(true);
    expect(ListingDescription.create({ ...valid, capacity: 0 }).isFailure()).toBe(true);
    expect(ListingDescription.create({ ...valid, capacity: 17 }).isFailure()).toBe(true);
    expect(ListingDescription.create({ ...valid, nightlyPrice: 99 }).isFailure()).toBe(true);
    expect(ListingDescription.create({ ...valid, cleaningFee: -1 }).isFailure()).toBe(true);
  });

  it('refuses a policy outside flexible, moderate and strict', () => {
    expect(ListingDescription.create({ ...valid, cancellationPolicy: 'lenient' }).isFailure()).toBe(true);
  });

  it('compares by value', () => {
    const a = ListingDescription.create(valid);
    const b = ListingDescription.create({ ...valid });
    const c = ListingDescription.create({ ...valid, city: 'Porto' });

    expect(a.data?.equals(b.data as ListingDescription)).toBe(true);
    expect(a.data?.equals(c.data as ListingDescription)).toBe(false);
  });
});
