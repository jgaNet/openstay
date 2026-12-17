import { ActivityEntry, ConnectionStatus, Mapping } from './DTOs';

/**
 * An establishment's connection as its owner, managers and viewers read it. `hotelCode` is the code the host enters in the channel
 * manager for the property (ADR 162), read by the owner and the managers only (null to a viewer); while the connection is pending,
 * `hotelCodeExpiresAt` says until when the channel manager may send it, and `hotelCodeExpired` whether that time is past (the
 * establishment is then connected again for a new code).
 */
export interface ConnectionView {
  id: string;
  establishmentId: string;
  organisationId: string;
  channel: string;
  propertyId: string;
  status: ConnectionStatus;
  connectedAt: string;
  mappings: Mapping[];
  hotelCode: string | null;
  hotelCodeExpiresAt: string | null;
  hotelCodeExpired: boolean;
}

/** A booking that is not told yet: not told (no channel manager, a type not mapped), or whose telling failed and is tried again. */
export interface NotToldView {
  bookingId: string;
  subject: 'reservation' | 'change' | 'cancellation';
  reason: string;
  at: string;
}

/** What a connection received and told, the newest first, and what is not told yet. */
export interface ActivityView {
  connectionId: string;
  establishmentId: string;
  organisationId: string;
  entries: ActivityEntry[];
  notTold: NotToldView[];
}
