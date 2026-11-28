/** What a flag says an account did: cancel many bookings as a traveller, or send the same first message to many hosts (feature 68). */
export type FlagKind = 'many-cancellations' | 'same-message';

/** A booking the account cancelled as its traveller, and when. */
export interface CancellationSnapshot {
  bookingId: string;
  at: string;
}

/** The first message of a conversation the account started, the host it was written to, and when. */
export interface FirstMessageSnapshot {
  conversationId: string;
  hostId: string;
  text: string;
  at: string;
}

/** A flag raised on the account: its own id, its kind, and the time of the cancellation or the message that raised it. */
export interface FlagSnapshot {
  id: string;
  kind: FlagKind;
  at: string;
}

export interface AccountWatchSnapshot {
  id: string;
  version: number;
  accountId: string;
  cancellations: CancellationSnapshot[];
  firstMessages: FirstMessageSnapshot[];
  flags: FlagSnapshot[];
}

/** A cancellation by the account as a traveller, as Booking said it. */
export interface CancellationInput {
  bookingId: string;
  at: Date;
}

/** A conversation the account started, as Messaging said it: the listing's host and the first message's text, exactly. */
export interface FirstMessageInput {
  conversationId: string;
  hostId: string;
  text: string;
  at: Date;
}
