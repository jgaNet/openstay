import { ChannelUpdate } from '@Contexts/Distribution/Domain/Connection/ChannelUpdate';

/**
 * What a request to the channel manager's webhook says, once read (ADR 151, webhooks-as-they-come):
 * - `unconfigured`: Port Ouvert holds no secret for the channel manager, so nothing it sends can be believed; nothing is applied.
 * - `refused`: the channel manager's signature is missing or does not match; nothing is applied.
 * - `unreadable`: signed, but not an update in the channel manager's format.
 * - `updates`: what it says, in Distribution's words: one update per property it speaks of, in the order sent.
 */
export type ChannelUpdateReading =
  | { outcome: 'unconfigured' }
  | { outcome: 'refused' }
  | { outcome: 'unreadable' }
  | { outcome: 'updates'; updates: ChannelUpdate[] };

/**
 * The channel manager's updates, read into Distribution's words: whether one came from the channel manager, and what it says of a
 * property's room types and nights. The channel manager's format stays behind it: a second channel manager is a second adapter.
 */
export interface IChannelUpdates {
  /** The channel this adapter reads, as a connection names it (`channex`). */
  readonly channel: string;
  read(rawBody: string, headers: Record<string, string | string[] | undefined>): ChannelUpdateReading;
}
