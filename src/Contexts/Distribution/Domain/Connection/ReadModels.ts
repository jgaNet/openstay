import { ActivityEntry, ConnectionStatus, Mapping } from './DTOs';

/** An establishment's connection as its owner, managers and viewers read it. */
export interface ConnectionView {
  id: string;
  establishmentId: string;
  organisationId: string;
  channel: string;
  propertyId: string;
  status: ConnectionStatus;
  connectedAt: string;
  mappings: Mapping[];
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
