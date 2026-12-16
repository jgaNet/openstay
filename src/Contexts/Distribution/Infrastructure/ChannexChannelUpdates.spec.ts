import { ChannexChannelUpdates } from './ChannexChannelUpdates';

const KEY = 'a-key-configured-on-akoste';

const body = JSON.stringify({
  data: [
    {
      type: 'changes_notification',
      attributes: {
        request_id: 'req-1',
        hotel_code: 'prop-1',
        changes: [
          {
            availability_changes: {
              room_type_id: 'cm-room',
              rate_plan_id: 'cm-rate',
              date_from: '2027-03-02',
              date_to: '2027-03-03',
              availability: 0,
            },
          },
          {
            room_type_id: 'cm-room',
            rate_plan_id: 'cm-rate',
            date_from: '2027-03-02',
            date_to: '2027-03-02',
            rates: [{ rate: '95.50', currency: 'EUR', fraction_size: 2 }],
            closed_to_arrival: true,
            min_stay_arrival: 0,
          },
        ],
      },
    },
  ],
});

describe('ChannexChannelUpdates (the hotel-distribution storm)', () => {
  it('refuses an update with no key or another key than the one configured, and accepts none while none is configured', () => {
    const updates = new ChannexChannelUpdates(KEY);
    expect(updates.read(body, {}).outcome).toBe('refused');
    expect(updates.read(body, { 'api-key': 'another-key' }).outcome).toBe('refused');
    expect(updates.read(body, { 'api-key': [KEY, KEY] }).outcome).toBe('refused');
    expect(new ChannexChannelUpdates(undefined).read(body, { 'api-key': KEY }).outcome).toBe('unconfigured');
    expect(new ChannexChannelUpdates('').read(body, { 'api-key': '' }).outcome).toBe('unconfigured');
  });

  it('reads a signed update in Distribution’s words, its last night included', () => {
    const reading = new ChannexChannelUpdates(KEY).read(body, { 'api-key': KEY });
    expect(reading).toEqual({
      outcome: 'updates',
      updates: [
        {
          requestId: 'req-1',
          propertyId: 'prop-1',
          sentAt: null,
          changes: [
            { kind: 'availability', channelRoomTypeId: 'cm-room', from: '2027-03-02', to: '2027-03-04', rooms: 0 },
            {
              kind: 'rates',
              channelRoomTypeId: 'cm-room',
              channelRateId: 'cm-rate',
              from: '2027-03-02',
              to: '2027-03-03',
              price: 9550,
              currency: 'EUR',
            },
            {
              kind: 'restrictions',
              channelRoomTypeId: 'cm-room',
              channelRateId: 'cm-rate',
              from: '2027-03-02',
              to: '2027-03-03',
              minNightsFromArrival: 1,
              closedToArrival: true,
              closedToDeparture: null,
            },
          ],
        },
      ],
    });
  });

  it('answers a signed body it cannot read as unreadable', () => {
    const updates = new ChannexChannelUpdates(KEY);
    expect(updates.read('not json', { 'api-key': KEY }).outcome).toBe('unreadable');
    expect(updates.read(JSON.stringify({ data: [{ type: 'other' }] }), { 'api-key': KEY }).outcome).toBe('unreadable');
  });
  it('reads a fraction_size of 0 to 3 only, and says any other as a price not accepted (ADR 156)', () => {
    const priced = (fractionSize: unknown): number | undefined => {
      const one = JSON.stringify({
        data: [
          {
            type: 'changes_notification',
            attributes: {
              request_id: 'req-1',
              hotel_code: 'prop-1',
              changes: [
                {
                  room_type_id: 'cm-room',
                  rate_plan_id: 'cm-rate',
                  date_from: '2027-03-02',
                  date_to: '2027-03-02',
                  rates: [{ rate: '95', currency: 'EUR', fraction_size: fractionSize }],
                },
              ],
            },
          },
        ],
      });
      const reading = new ChannexChannelUpdates(KEY).read(one, { 'api-key': KEY });
      if (reading.outcome !== 'updates') return undefined;
      const change = reading.updates[0].changes.find(each => each.kind === 'rates');
      return change && change.kind === 'rates' ? change.price : undefined;
    };
    expect(priced(0)).toBe(95);
    expect(priced(3)).toBe(95000);
    expect(priced(undefined)).toBe(9500);
    expect(priced(4)).toBeNaN();
    expect(priced(300)).toBeNaN();
    expect(priced(-1)).toBeNaN();
    expect(priced(1.5)).toBeNaN();
  });
});
