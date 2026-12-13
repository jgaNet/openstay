import { IResult, Result } from '@Architecture/Domain';

import { IChannelManager, ReservationMessage } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { ChannelManagerDidNotAnswer } from '@Contexts/Distribution/Domain/Connection/ConnectionExceptions';
import { DAY_MS, dayOf, parseDay } from '@Contexts/Distribution/Domain/Night';

/** How long Channex is waited for before the telling fails, to be tried again from the outbox. */
const TIMEOUT_MS = 10_000;

/**
 * Tells Channex each reservation, as its Open Channel API takes a booking from a channel (read from docs.channex.io, "Open Channel
 * API"): `POST <CHANNEX_BASE_URL>/api/v1/channel_webhooks/open_channel/new_booking`, with Port Ouvert's key in the `api-key` header
 * (CHANNEX_API_KEY), and `{ booking: { status, provider_code, hotel_code, reservation_id, ota_name, arrival_date, departure_date,
 * currency, payment_collect, customer, rooms: [{ room_type_code, occupancy, days: [{ date, price, rate_plan_code }] }] } }`. A stay
 * paid on Port Ouvert is `payment_collect: "ota"`: the hotel collects nothing. Any answer but a 2xx, or none, is a failure.
 *
 * What is not verified against a test property (ADR 151's open hot spot): that a change and a cancellation go to the same address with
 * `status: "modified"` and `"cancelled"`; that `room_type_code` and `rate_plan_code` are the codes the hotel mapped; the occupancy, which
 * Booking's facts do not carry (one adult is told); the customer, whom Port Ouvert does not tell (the booking's reference is the surname);
 * each night's price, the total spread over the nights, the remainder on the first; and the `provider_code` (CHANNEX_PROVIDER_CODE,
 * `OpenChannel` under test).
 */
export class ChannexChannelManager implements IChannelManager {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
    private readonly providerCode: string,
  ) {}

  async tell(reservation: ReservationMessage): Promise<IResult<'told' | 'unconfigured'>> {
    try {
      const response = await fetch(
        `${this.baseUrl.replace(/\/$/, '')}/api/v1/channel_webhooks/open_channel/new_booking`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'api-key': this.apiKey },
          body: JSON.stringify({ booking: bookingOf(reservation, this.providerCode) }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (!response.ok) return Result.fail(new ChannelManagerDidNotAnswer(`Channex answered ${response.status}`));
      return Result.ok('told');
    } catch (error) {
      return Result.fail(new ChannelManagerDidNotAnswer(error instanceof Error ? error.message : 'no answer'));
    }
  }
}

/** The reservation in Channex's words. */
export function bookingOf(reservation: ReservationMessage, providerCode: string): Record<string, unknown> {
  const first = (parseDay(reservation.checkIn) as Date).getTime();
  const count = Math.max(1, Math.round(((parseDay(reservation.checkOut) as Date).getTime() - first) / DAY_MS));
  const each = Math.floor(reservation.total / count);
  const days = Array.from({ length: count }, (_, i) => ({
    date: dayOf(new Date(first + i * DAY_MS)),
    price: decimal(i === 0 ? reservation.total - each * (count - 1) : each),
    rate_plan_code: reservation.channelRateId,
  }));
  return {
    status: reservation.status,
    provider_code: providerCode,
    hotel_code: reservation.propertyId,
    reservation_id: reservation.bookingId,
    ota_name: 'Port Ouvert',
    arrival_date: reservation.checkIn,
    departure_date: reservation.checkOut,
    currency: reservation.currency,
    payment_collect: 'ota',
    payment_type: null,
    notes: 'Prepaid through Port Ouvert',
    customer: { surname: `Port Ouvert ${reservation.bookingId}` },
    rooms: [
      {
        index: 0,
        room_type_code: reservation.channelRoomTypeId,
        occupancy: { adults: 1, children: 0, infants: 0 },
        days,
      },
    ],
  };
}

/** An amount in the minor unit, written with two decimals, as Channex writes prices. */
function decimal(minor: number): string {
  return (minor / 100).toFixed(2);
}
