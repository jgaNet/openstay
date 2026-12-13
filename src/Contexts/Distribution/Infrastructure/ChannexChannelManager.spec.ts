import { ReservationMessage } from '@Contexts/Distribution/Application/Ports/IChannelManager';

import { bookingOf } from './ChannexChannelManager';

const reservation: ReservationMessage = {
  status: 'new',
  propertyId: 'prop-1',
  bookingId: 'b-1',
  channelRoomTypeId: 'cm-room',
  channelRateId: 'cm-rate',
  checkIn: '2027-03-02',
  checkOut: '2027-03-05',
  total: 30001,
  currency: 'EUR',
};

describe('ChannexChannelManager (the hotel-distribution storm)', () => {
  it('tells a booking as a reservation prepaid through Port Ouvert, its total spread over its nights', () => {
    const booking = bookingOf(reservation, 'OpenChannel');
    expect(booking).toMatchObject({
      status: 'new',
      provider_code: 'OpenChannel',
      hotel_code: 'prop-1',
      reservation_id: 'b-1',
      arrival_date: '2027-03-02',
      departure_date: '2027-03-05',
      currency: 'EUR',
      payment_collect: 'ota',
    });
    expect((booking.rooms as { room_type_code: string; days: unknown[] }[])[0]).toMatchObject({
      room_type_code: 'cm-room',
      days: [
        { date: '2027-03-02', price: '100.01', rate_plan_code: 'cm-rate' },
        { date: '2027-03-03', price: '100.00', rate_plan_code: 'cm-rate' },
        { date: '2027-03-04', price: '100.00', rate_plan_code: 'cm-rate' },
      ],
    });
  });
});
