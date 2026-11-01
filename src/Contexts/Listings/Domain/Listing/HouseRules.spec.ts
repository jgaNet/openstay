import { HouseRules } from '@Contexts/Listings/Domain/Listing/HouseRules';

const rules = { pets: false, smoking: false, events: false, checkInFrom: '15:00', checkOutBefore: '11:00' };

describe('HouseRules', () => {
  it('forbids pets, smoking and events, and keeps 15:00 and 11:00 until a host declares them', () => {
    expect(HouseRules.defaults().fields).toEqual(rules);
  });

  it('accepts any time of day as HH:MM, from 00:00 to 23:59', () => {
    expect(HouseRules.from({ ...rules, checkInFrom: '00:00', checkOutBefore: '23:59' }).data?.fields).toEqual({
      ...rules,
      checkInFrom: '00:00',
      checkOutBefore: '23:59',
    });
  });

  it('refuses a time that is not a time of day, with its name', () => {
    expect(HouseRules.from({ ...rules, checkInFrom: '25:00' }).error?.type).toBe('HouseRuleTimeInvalid');
    expect(HouseRules.from({ ...rules, checkOutBefore: 'noon' }).error?.type).toBe('HouseRuleTimeInvalid');
    expect(HouseRules.from({ ...rules, checkOutBefore: '9:00' }).error?.type).toBe('HouseRuleTimeInvalid');
    expect(HouseRules.from({ ...rules, checkOutBefore: '24:00' }).error?.type).toBe('HouseRuleTimeInvalid');
  });
});
