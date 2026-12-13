import { IResult } from '@Architecture/Domain';

/**
 * A reservation told to the channel manager, in Distribution's words: a booking of a unit of the room type mapped to the channel
 * manager's room type and rate, from `checkIn` to `checkOut` (YYYY-MM-DD), prepaid through Port Ouvert for `total` in the minor unit of
 * `currency`. `status` says whether it is new, modified (moved to other dates) or cancelled.
 */
export interface ReservationMessage {
  status: 'new' | 'modified' | 'cancelled';
  propertyId: string;
  bookingId: string;
  channelRoomTypeId: string;
  channelRateId: string;
  checkIn: string;
  checkOut: string;
  total: number;
  currency: string;
}

/**
 * The channel manager, told each reservation Port Ouvert made (ADR 151). `told` when it took it; `unconfigured` when Port Ouvert has no access
 * to a channel manager, so the reservation is noted as not told rather than tried for ever; a failed Result when it did not answer or
 * refused, so the reaction fails and is tried again from the outbox.
 */
export interface IChannelManager {
  tell(reservation: ReservationMessage): Promise<IResult<'told' | 'unconfigured'>>;
}
