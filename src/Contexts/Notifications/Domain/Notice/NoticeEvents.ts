import { DomainEvent } from '@Architecture/Domain';

import { NoticeBody } from './DTOs';

/** A notice is owed. Its body is fixed here, and it stays owed until the service accepts it. */
export class NoticeOwedEvent extends DomainEvent<{ noticeId: string; body: NoticeBody }> {}

/** The outside service accepted the notice with a 2xx: it is not sent again. */
export class NoticeAcceptedEvent extends DomainEvent<{ noticeId: string }> {}
