import { CommandEvent } from '@Architecture/Domain';

export interface MarkNotificationsReadPayload {
  /** The newest notification the account has seen: it and every one owed before it are read. */
  upTo: string;
}

/** A signed-in account has read its notifications up to one of them. */
export class MarkNotificationsReadCommandEvent extends CommandEvent<MarkNotificationsReadPayload> {}
