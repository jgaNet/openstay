import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * The channel manager said how many rooms of a room type are free on some nights, as Distribution says it to Hotels (ADR 151, the
 * hotel-distribution storm): `roomTypeId` is the type's id in Hotels, `establishmentId` its establishment's, `connectionId` the
 * connection that received it, and each night (YYYY-MM-DD) says `rooms`, the rooms free. Hotels closes or opens that many units on each
 * night, never a counter. `at` is when the channel manager sent it (or when it was received when it does not say), in ISO 8601: a night
 * is only said when it is newer than the one said before. Delivery is at least once: units already closed or opened stay so and nothing
 * is recorded again.
 */
export interface ChannelAvailabilityReceivedPayload {
  connectionId: string;
  establishmentId: string;
  roomTypeId: string;
  nights: { date: string; rooms: number }[];
  at: string;
}

export class ChannelAvailabilityReceivedIntegrationEvent extends IntegrationEvent<ChannelAvailabilityReceivedPayload> {}

/**
 * The channel manager said the price of some nights of a room type, for the one rate followed (the public one), as Distribution says it to
 * Hotels (ADR 151): each night (YYYY-MM-DD) with its `price`, in the minor unit of `currency`, the channel manager's. Hotels sets the
 * units' nightly price for those nights, in the establishment's currency. `at` is as in ChannelAvailabilityReceived. Delivery is at
 * least once: the same prices set again change nothing.
 */
export interface ChannelRatesReceivedPayload {
  connectionId: string;
  establishmentId: string;
  roomTypeId: string;
  currency: string;
  nights: { date: string; price: number }[];
  at: string;
}

export class ChannelRatesReceivedIntegrationEvent extends IntegrationEvent<ChannelRatesReceivedPayload> {}

/**
 * The channel manager said what it allows on some nights of a room type, as Distribution says it to Hotels (ADR 151): each night
 * (YYYY-MM-DD) with the least number of nights of a stay arriving that night (`minNightsFromArrival`), and whether it is closed to arrival
 * and to departure; null says the channel manager did not speak of it, and that night keeps what it had. `at` is as in
 * ChannelAvailabilityReceived. Delivery is at least once: the same restrictions set again change nothing.
 */
export interface ChannelRestrictionsReceivedPayload {
  connectionId: string;
  establishmentId: string;
  roomTypeId: string;
  nights: {
    date: string;
    minNightsFromArrival: number | null;
    closedToArrival: boolean | null;
    closedToDeparture: boolean | null;
  }[];
  at: string;
}

export class ChannelRestrictionsReceivedIntegrationEvent extends IntegrationEvent<ChannelRestrictionsReceivedPayload> {}

/**
 * An establishment was disconnected from its channel manager, as Distribution says it to Hotels (ADR 151): `connectionId` is the
 * connection, `establishmentId` the establishment. Hotels opens every night the channel manager had closed of every unit of every room
 * type of it. `at` is when, in ISO 8601. Delivery is at least once: nights already open stay open and nothing is recorded again.
 */
export interface EstablishmentDisconnectedPayload {
  connectionId: string;
  establishmentId: string;
  at: string;
}

export class EstablishmentDisconnectedIntegrationEvent extends IntegrationEvent<EstablishmentDisconnectedPayload> {}

/**
 * A booking's telling to the channel manager was given up, as Distribution says it to Notifications (ADR 183): told again later and
 * later, it still failed three days after its first failure. `subject` is what was not told (the reservation, a change of dates, a
 * cancellation), `bookingId` the booking, `connectionId`, `establishmentId` and `organisationId` the connection, its establishment and
 * its organisation, whose owner and managers are to tell the channel manager by hand. `at` is when, in ISO 8601. Delivery is at least
 * once: a booking's subject given up owes one notice.
 */
export interface TellingGivenUpPayload {
  connectionId: string;
  establishmentId: string;
  organisationId: string;
  bookingId: string;
  subject: 'reservation' | 'change' | 'cancellation';
  at: string;
}

export class TellingGivenUpIntegrationEvent extends IntegrationEvent<TellingGivenUpPayload> {}
