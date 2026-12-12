import { HostChannels } from './HostChannels';

describe('HostChannels (the outside-stays storm)', () => {
  it('says airbnb collects the tourist tax and no other channel does, until the host says otherwise', () => {
    const channels = HostChannels.forHost('host-1');

    expect(channels.touristTaxes()).toEqual([
      { channel: 'airbnb', collects: true },
      { channel: 'bookingCom', collects: false },
      { channel: 'vrbo', collects: false },
      { channel: 'phone', collects: false },
      { channel: 'direct', collects: false },
      { channel: 'other', collects: false },
    ]);
    expect(channels.collectsTouristTax(null)).toBe(false);
  });

  it('keeps what the host says of a channel, and records it only when it changed', () => {
    const channels = HostChannels.forHost('host-1');

    expect(channels.setTouristTax('airbnb', true).isSuccess()).toBe(true);
    expect(channels.setTouristTax('airbnb', false).isSuccess()).toBe(true);
    expect(channels.setTouristTax('vrbo', true).isSuccess()).toBe(true);

    expect(channels.collectsTouristTax('airbnb')).toBe(false);
    expect(channels.collectsTouristTax('vrbo')).toBe(true);
    expect(channels.pullDomainEvents().map(event => event.payload)).toEqual([
      { hostId: 'host-1', channel: 'airbnb', collects: false },
      { hostId: 'host-1', channel: 'vrbo', collects: true },
    ]);

    const again = HostChannels.fromSnapshot(channels.toSnapshot());
    expect(again.collectsTouristTax('airbnb')).toBe(false);
  });

  it('refuses a channel that is not one of the list, by name', () => {
    expect(HostChannels.forHost('host-1').setTouristTax('expedia', true).error?.type).toBe('InvalidOutsideChannel');
  });
});
