import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** The units of a room type, each by its listing's id, with the nights (YYYY-MM-DD, in date order) a fact speaks of. */
export interface UnitNightsPayload {
  roomTypeId: string;
  units: { unitId: string; nights: string[] }[];
  at: string;
}

/**
 * The channel manager closed some nights of some units, as Hotels says it to Booking (ADR 151, the hotel-distribution storm): each unit is
 * a listing, and its calendar keeps those nights closed by the channel manager, apart from its host's blocks, as imported nights are. `at`
 * is when Hotels decided it, in ISO 8601. Delivery is at least once: nights already closed stay closed and nothing is recorded again.
 */
export class UnitsClosedByChannelIntegrationEvent extends IntegrationEvent<UnitNightsPayload> {}

/**
 * The channel manager opened again some nights of some units it had closed, or the establishment was disconnected, as Hotels says it to
 * Booking (ADR 151): each unit's calendar frees those nights, if the channel manager closed them, and no other. Delivery is at least once:
 * nights already open stay open and nothing is recorded again.
 */
export class UnitsOpenedByChannelIntegrationEvent extends IntegrationEvent<UnitNightsPayload> {}

/**
 * The channel manager priced some nights of a room type, as Hotels says it to Pricing (ADR 151): `unitIds` are the listings of its units,
 * and each night (YYYY-MM-DD) has its `price`, in the minor unit of `currency`, the establishment's. Pricing prices each unit's nights as a
 * host would through SetNightlyPrices. Delivery is at least once: the same prices set again change nothing.
 */
export interface RoomTypeRatesSetPayload {
  roomTypeId: string;
  unitIds: string[];
  currency: string;
  nights: { date: string; price: number }[];
  at: string;
}

export class RoomTypeRatesSetIntegrationEvent extends IntegrationEvent<RoomTypeRatesSetPayload> {}

/**
 * The channel manager restricted some nights of a room type, as Hotels says it to Booking (ADR 151): `unitIds` are the listings of its
 * units, and each night (YYYY-MM-DD) has the least number of nights of a stay arriving that night, and whether it is closed to arrival and
 * to departure; null keeps what the night had. Booking keeps them in each unit's calendar, as a host sets them through
 * SetNightRestrictions. Delivery is at least once: the same restrictions set again change nothing.
 */
export interface RoomTypeRestrictionsSetPayload {
  roomTypeId: string;
  unitIds: string[];
  nights: {
    date: string;
    minNightsFromArrival: number | null;
    closedToArrival: boolean | null;
    closedToDeparture: boolean | null;
  }[];
  at: string;
}

export class RoomTypeRestrictionsSetIntegrationEvent extends IntegrationEvent<RoomTypeRestrictionsSetPayload> {}
