import { DomainEvent } from '@Architecture/Domain';

/**
 * An establishment was connected to its property in the channel manager, by the property's id there (ADR 151): pending, until the
 * channel manager sends the hotel code it was given (ConnectionProven, ADR 162). The code is a secret and is not said here.
 */
export class EstablishmentConnectedEvent extends DomainEvent<{
  connectionId: string;
  establishmentId: string;
  channel: string;
  propertyId: string;
  by: string;
  at: string;
}> {}

/**
 * The channel manager sent the hotel code a pending connection was given (ADR 162): whoever entered it controls the property in the
 * channel manager, and the connection is connected; what the channel manager sends is applied from now.
 */
export class ConnectionProvenEvent extends DomainEvent<{
  connectionId: string;
  establishmentId: string;
  at: string;
}> {}

/** Each room type named is the channel manager's room type named beside it, and its rate followed is the one named. */
export class RoomTypesMappedEvent extends DomainEvent<{
  connectionId: string;
  establishmentId: string;
  mappings: { roomTypeId: string; channelRoomTypeId: string; channelRateId: string }[];
  by: string;
  at: string;
}> {}

/** The connection was paused: what the channel manager sends is recorded and applied to nothing until it is resumed. */
export class ConnectionPausedEvent extends DomainEvent<{
  connectionId: string;
  establishmentId: string;
  by: string;
  at: string;
}> {}

/** The connection was resumed: what the channel manager sends is applied again. */
export class ConnectionResumedEvent extends DomainEvent<{
  connectionId: string;
  establishmentId: string;
  by: string;
  at: string;
}> {}

/** The establishment was disconnected from the channel manager: every night it had closed is to be opened (ADR 151). */
export class EstablishmentDisconnectedEvent extends DomainEvent<{
  connectionId: string;
  establishmentId: string;
  by: string;
  at: string;
}> {}

/** The channel manager said how many rooms of a room type are free on each night named (`rooms`), newer than what was applied. */
export class ChannelAvailabilityReceivedEvent extends DomainEvent<{
  connectionId: string;
  establishmentId: string;
  roomTypeId: string;
  nights: { date: string; rooms: number }[];
  at: string;
}> {}

/** The channel manager said the price of each night named of a room type, for the rate followed, in the minor unit of `currency`. */
export class ChannelRatesReceivedEvent extends DomainEvent<{
  connectionId: string;
  establishmentId: string;
  roomTypeId: string;
  currency: string;
  nights: { date: string; price: number }[];
  at: string;
}> {}

/**
 * The channel manager said what it allows on each night named of a room type: the least number of nights of a stay arriving that
 * night, whether it is closed to arrival, whether to departure; null says the channel manager did not speak of it.
 */
export class ChannelRestrictionsReceivedEvent extends DomainEvent<{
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
}> {}

/** A booking of a unit was told to the channel manager as a reservation of the unit's type, prepaid through Akoste. */
export class ReservationToldEvent extends DomainEvent<{
  connectionId: string;
  bookingId: string;
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
  at: string;
}> {}

/** A booking told was moved to other dates, and the change was told to the channel manager. */
export class ReservationChangeToldEvent extends DomainEvent<{
  connectionId: string;
  bookingId: string;
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
  at: string;
}> {}

/** A booking told was cancelled or lapsed, and the cancellation was told to the channel manager. */
export class ReservationCancellationToldEvent extends DomainEvent<{
  connectionId: string;
  bookingId: string;
  roomTypeId: string;
  at: string;
}> {}

/**
 * A booking's telling to the channel manager was given up, three days after it first failed (ADR 183): its reservation, its change or
 * its cancellation (`subject`) is not told, and the organisation is to tell the channel manager by hand.
 */
export class TellingGivenUpEvent extends DomainEvent<{
  connectionId: string;
  establishmentId: string;
  organisationId: string;
  bookingId: string;
  subject: 'reservation' | 'change' | 'cancellation';
  at: string;
}> {}
