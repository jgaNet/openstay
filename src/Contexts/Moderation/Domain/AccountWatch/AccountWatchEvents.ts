import { DomainEvent } from '@Architecture/Domain';

import { FlagKind } from './DTOs';

/** An account was flagged for the administrators: what it did, and when the cancellation or the message that raised it was. */
export class AccountFlaggedEvent extends DomainEvent<{
  flagId: string;
  accountId: string;
  kind: FlagKind;
  at: string;
}> {}
