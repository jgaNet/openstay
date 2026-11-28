import { TouristTax } from './TouristTax';

describe('TouristTax', () => {
  it('is 0 until the host declares one', () => {
    expect(TouristTax.unset().value.perGuestPerNight).toBe(0);
  });

  it('takes whole cents, 0 or more', () => {
    expect(TouristTax.create(0).isSuccess()).toBe(true);
    expect(TouristTax.create(250).isSuccess()).toBe(true);
    expect(TouristTax.create(-1).isFailure()).toBe(true);
    expect(TouristTax.create(1.5).isFailure()).toBe(true);
    expect(TouristTax.create('250').isFailure()).toBe(true);
  });
});
