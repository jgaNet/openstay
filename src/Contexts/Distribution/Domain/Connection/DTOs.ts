/**
 * Where a connection stands: pending (made, waiting for the channel manager to send the hotel code it was given, ADR 162), connected,
 * paused (received, applied to nothing), or disconnected.
 */
export type ConnectionStatus = 'pending' | 'connected' | 'paused' | 'disconnected';

/** One room type of the establishment, as the channel manager's room type, and the one rate of it followed (the public one). */
export interface Mapping {
  roomTypeId: string;
  channelRoomTypeId: string;
  channelRateId: string;
}

/**
 * A booking of a unit of the establishment, as the connection knows it: what was told of it last (`told`, `changed`, `cancelled`), or
 * that it was not told (`notTold`), with why. `total` is the booking's last total, in the minor unit of `currency`.
 */
export interface Reservation {
  bookingId: string;
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
  total: number;
  currency: string;
  status: 'told' | 'changed' | 'cancelled' | 'notTold';
  reason: string | null;
}

/**
 * One line of the connection's activity: an update received (`received`), one applied to nothing (`ignored`, with why), a reservation
 * told (`told`) or not told (`notTold`, with why). `subject` says what it was about; `nights` how many nights an update spoke of.
 */
export interface ActivityEntry {
  at: string;
  kind: 'received' | 'ignored' | 'told' | 'notTold';
  subject: 'availability' | 'rates' | 'restrictions' | 'update' | 'reservation' | 'change' | 'cancellation';
  roomTypeId: string | null;
  bookingId: string | null;
  nights: number;
  reason: string | null;
}

/** An update received: its request's id, and when it came (ISO 8601). */
export interface RequestReceived {
  id: string;
  at: string;
}

export interface ConnectionSnapshot {
  id: string;
  version: number;
  establishmentId: string;
  organisationId: string;
  channel: string;
  propertyId: string;
  /**
   * The code Akoste gave the connection, which the host enters as the hotel code of Akoste's channel in the channel manager, and which
   * the channel manager sends with each update (ADR 162): a secret, known to the host and the channel manager only.
   */
  hotelCode: string;
  status: ConnectionStatus;
  /** When the hotel code was given while the connection is pending; when it was proven, once connected. */
  connectedAt: string;
  mappings: Mapping[];
  /** By `<kind>|<roomTypeId>|<night>`, the instant of the update last applied to that night (ISO 8601). */
  applied: Record<string, string>;
  /** The updates received in the last REQUEST_IDS_DAYS days, by their request's id and when they came, the newest first. */
  requestIds: RequestReceived[];
  reservations: Reservation[];
  /** The newest first, ACTIVITY_MAX at most. */
  activity: ActivityEntry[];
}
