import { Exception } from '@Architecture/Domain';

/** Only the owner of the establishment's organisation, or one of its managers, connects it to a channel manager and maps it. */
export class NotAnEstablishmentManager extends Exception {
  constructor() {
    super({
      service: 'Distribution',
      type: 'NotAnEstablishmentManager',
      message: 'Only the owner or a manager of the organisation connects its establishments to a channel manager',
    });
  }
}

/**
 * An establishment has one connection: a second one is refused while the first is connected or paused (a pending one is given a new
 * hotel code instead, ADR 162).
 */
export class ConnectionAlreadyThere extends Exception {
  constructor(establishmentId: string) {
    super({
      service: 'Distribution',
      type: 'ConnectionAlreadyThere',
      message: 'The establishment is already connected to a channel manager',
      context: { establishmentId },
    });
  }
}

/** The property's id in the channel manager is a text of 1 to 100 characters. */
export class InvalidPropertyId extends Exception {
  constructor(propertyId: unknown) {
    super({
      service: 'Distribution',
      type: 'InvalidPropertyId',
      message: "The property's id in the channel manager is a text of 1 to 100 characters",
      context: { propertyId },
    });
  }
}

/** A room type mapped is one of the establishment's own. */
export class RoomTypeNotOfEstablishment extends Exception {
  constructor(roomTypeId: string) {
    super({
      service: 'Distribution',
      type: 'RoomTypeNotOfEstablishment',
      message: 'The room type is not one of the establishment',
      context: { roomTypeId },
    });
  }
}

/**
 * A mapping names, for each room type at most once, the channel manager's room type (each at most once) and the one rate followed,
 * each a text of 1 to 100 characters.
 */
export class InvalidMapping extends Exception {
  constructor(reason: string) {
    super({
      service: 'Distribution',
      type: 'InvalidMapping',
      message: `The mapping is not one the connection can follow: ${reason}`,
      context: { reason },
    });
  }
}

/** A disconnected connection is neither mapped, paused nor resumed: the establishment is connected again first. */
export class ConnectionDisconnected extends Exception {
  constructor() {
    super({
      service: 'Distribution',
      type: 'ConnectionDisconnected',
      message: 'The connection is disconnected',
    });
  }
}

/**
 * A pending connection is neither paused nor resumed: it is connected once the channel manager sends the hotel code Akoste gave it
 * (ADR 162), and until then nothing it sends is applied anyway.
 */
export class ConnectionPending extends Exception {
  constructor() {
    super({
      service: 'Distribution',
      type: 'ConnectionPending',
      message: 'The connection waits for the channel manager to send the hotel code it was given',
    });
  }
}

/** The channel manager did not take what it was told: it did not answer, or refused it. It is told again from the outbox. */
export class ChannelManagerDidNotAnswer extends Exception {
  constructor(reason: string) {
    super({
      service: 'Distribution',
      type: 'ChannelManagerDidNotAnswer',
      message: `The channel manager did not take the reservation: ${reason}`,
      context: { reason },
    });
  }
}

/**
 * A booking whose telling failed is told again later and later (ADR 183): until `at`, it is not told, and the fact waits in the outbox.
 */
export class TellingPostponed extends Exception {
  constructor(bookingId: string, at: string) {
    super({
      service: 'Distribution',
      type: 'TellingPostponed',
      message: `Booking ${bookingId} is told to the channel manager again at ${at}`,
      context: { bookingId, at },
    });
  }
}
