import { TouristTax } from '@Contexts/Listings/Domain/Listing/TouristTax';

describe('TouristTax', () => {
  it('is zero until a host declares one', () => {
    expect(TouristTax.none().perGuestPerNight).toBe(0);
  });

  it('accepts a whole number of cents, zero or more', () => {
    expect(TouristTax.from({ perGuestPerNight: 0 }).data?.perGuestPerNight).toBe(0);
    expect(TouristTax.from({ perGuestPerNight: 250 }).data?.perGuestPerNight).toBe(250);
  });

  it('refuses a negative, fractional or non-numeric amount with its name', () => {
    expect(TouristTax.from({ perGuestPerNight: -1 }).error?.type).toBe('TouristTaxInvalid');
    expect(TouristTax.from({ perGuestPerNight: 1.5 }).error?.type).toBe('TouristTaxInvalid');
    expect(TouristTax.from({ perGuestPerNight: Number.NaN }).error?.type).toBe('TouristTaxInvalid');
  });
});
