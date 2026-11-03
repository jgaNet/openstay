import { ExtraGuestFee } from './ExtraGuestFee';

describe('ExtraGuestFee', () => {
  it('includes 1 to 20 guests, and charges a whole fee of 0 cents or more per guest and per night', () => {
    expect(ExtraGuestFee.create({ fromGuests: 1, perGuestPerNight: 0 }).isSuccess()).toBe(true);
    expect(ExtraGuestFee.create({ fromGuests: 20, perGuestPerNight: 1500 }).isSuccess()).toBe(true);
    expect(ExtraGuestFee.create({ fromGuests: 0, perGuestPerNight: 1500 }).isFailure()).toBe(true);
    expect(ExtraGuestFee.create({ fromGuests: 21, perGuestPerNight: 1500 }).isFailure()).toBe(true);
    expect(ExtraGuestFee.create({ fromGuests: 2.5, perGuestPerNight: 1500 }).isFailure()).toBe(true);
    expect(ExtraGuestFee.create({ fromGuests: 2, perGuestPerNight: -1 }).isFailure()).toBe(true);
    expect(ExtraGuestFee.create({ fromGuests: 2, perGuestPerNight: 10.5 }).isFailure()).toBe(true);
    expect(ExtraGuestFee.create({ fromGuests: '2', perGuestPerNight: 1500 }).isFailure()).toBe(true);
  });
});
