import { HouseRules } from './HouseRules';

const allowed = { pets: true, smoking: false, events: true, checkInFrom: '14:00', checkOutBefore: '10:30' };

describe('HouseRules', () => {
  it('are no pets, smoking or events, arrival from 15:00 and departure before 11:00 until declared', () => {
    expect(HouseRules.unset().value).toEqual({
      pets: false,
      smoking: false,
      events: false,
      checkInFrom: '15:00',
      checkOutBefore: '11:00',
    });
  });

  it('take yes or no for each flag, and times from 00:00 to 23:59', () => {
    expect(HouseRules.create(allowed).isSuccess()).toBe(true);
    expect(HouseRules.create({ ...allowed, checkInFrom: '00:00', checkOutBefore: '23:59' }).isSuccess()).toBe(true);
  });

  it('refuse a time that is not one, and a flag that is not yes or no', () => {
    expect(HouseRules.create({ ...allowed, checkInFrom: '25:00' }).isFailure()).toBe(true);
    expect(HouseRules.create({ ...allowed, checkOutBefore: 'noon' }).isFailure()).toBe(true);
    expect(HouseRules.create({ ...allowed, checkOutBefore: '9:00' }).isFailure()).toBe(true);
    expect(HouseRules.create({ ...allowed, pets: 'yes' }).isFailure()).toBe(true);
  });
});
