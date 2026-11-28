import { DomainEvent } from '@Architecture/Domain';

import { SwitchableNoticeKind } from './DTOs';

/**
 * An account changed some of its notice preferences: the kinds the change named, with their new values. The kinds it did not name
 * keep theirs, and a refused change records nothing.
 */
export class NoticePreferencesSetEvent extends DomainEvent<{
  accountId: string;
  changes: Partial<Record<SwitchableNoticeKind, boolean>>;
}> {}
