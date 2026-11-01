import { HouseRules } from '@Contexts/Listings/Domain/Listing/HouseRules';

const ALLOWED = { pets: true, smoking: false, events: false, checkInFrom: '16:30', checkOutBefore: '10:00' };

describe('HouseRules', () => {
  it('allows nothing and keeps 15:00 and 11:00 until its host declares them', () => {
    expect(HouseRules.defaults().details).toEqual({
      pets: false,
      smoking: false,
      events: false,
      checkInFrom: '15:00',
      checkOutBefore: '11:00',
    });
  });

  it('accepts each flag, and the times from 00:00 to 23:59', () => {
    expect(HouseRules.create(ALLOWED).data?.details).toEqual(ALLOWED);
    expect(HouseRules.create({ ...ALLOWED, checkInFrom: '00:00', checkOutBefore: '23:59' }).isSuccess()).toBe(true);
  });

  it.each([
    [{ checkInFrom: '25:00' }, 'InvalidCheckInTime'],
    [{ checkInFrom: 'noon' }, 'InvalidCheckInTime'],
    [{ checkInFrom: '9:00' }, 'InvalidCheckInTime'],
    [{ checkInFrom: '24:00' }, 'InvalidCheckInTime'],
    [{ checkOutBefore: '23:60' }, 'InvalidCheckOutTime'],
    [{ checkOutBefore: 'noon' }, 'InvalidCheckOutTime'],
    [{ pets: 'yes' }, 'InvalidHouseRule'],
  ])('refuses %j', (changes, type) => {
    const rules = HouseRules.create({ ...ALLOWED, ...(changes as object) } as typeof ALLOWED);
    expect(rules.isFailure()).toBe(true);
    expect(rules.error?.type).toBe(type);
  });
});
