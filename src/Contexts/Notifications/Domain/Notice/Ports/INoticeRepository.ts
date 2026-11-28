import { IResult } from '@Architecture/Domain';

import { NoticeKind } from '@Contexts/Notifications/Domain/Notice/DTOs';
import { Notice } from '@Contexts/Notifications/Domain/Notice/Notice';

/**
 * The notices in storage. `existsForBooking` answers the one fact about the collection the rule of one notice per booking
 * and kind needs; `findOwed` answers the notices the service has not accepted yet, oldest first.
 */
export interface INoticeRepository {
  findById(id: string): Promise<Notice | null>;
  findOwed(): Promise<Notice[]>;
  existsForBooking(bookingId: string, kind: NoticeKind): Promise<boolean>;
  save(notice: Notice): Promise<IResult<undefined>>;
}
