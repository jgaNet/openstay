import { IResult } from '@Architecture/Domain';

import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';

/** Loads and saves connections. It never hands out an identity: a connection's id is born when the establishment is connected. */
export interface IConnectionRepository {
  findById(id: string): Promise<Connection | null>;
  /** The establishment's connection, whatever its status, or null: an establishment has one at most. */
  findByEstablishment(establishmentId: string): Promise<Connection | null>;
  /**
   * The connection the channel manager's property is known by, by the hotel code Akoste gave it (ADR 162): the one not disconnected,
   * else the one disconnected last; null when none has it.
   */
  findByHotelCode(channel: string, hotelCode: string): Promise<Connection | null>;
  /** The connection a booking was told on, or not told on, or null when none knows it. */
  findByReservation(bookingId: string): Promise<Connection | null>;
  /** Saves the connection at the version it was read at; one changed since is a ConcurrencyConflict. */
  save(connection: Connection): Promise<IResult<undefined>>;
}
