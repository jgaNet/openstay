import { DomainEvent } from '@Architecture/Domain';

/**
 * An administrator wrote, as the Port Ouvert team, to an audience (ADR 133): `kind` and `accountIds` say whom they chose, `recipients`
 * the accounts it reached, in whose team conversation it is written; `text` the message and `sentAt` when.
 */
export class BroadcastSentEvent extends DomainEvent<{
  broadcastId: string;
  adminId: string;
  kind: string;
  accountIds: string[];
  recipients: number;
  text: string;
  sentAt: string;
}> {}
