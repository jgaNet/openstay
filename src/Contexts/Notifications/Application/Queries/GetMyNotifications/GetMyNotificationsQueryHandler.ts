import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { INotificationQueries } from '@Contexts/Notifications/Domain/Inbox/Ports/INotificationQueries';
import { NotificationsView } from '@Contexts/Notifications/Domain/Inbox/ReadModels';

export type GetMyNotificationsQuery = Record<string, never>;

/** How many notifications a screen is answered: the latest, newest first. */
export const NOTIFICATIONS_LISTED = 50;

/** The signed-in account's latest notifications, newest first, each new or read, and how many are new. */
export class GetMyNotificationsQueryHandler extends QueryHandler<
  INotificationQueries,
  GetMyNotificationsQuery,
  IResult<NotificationsView>
> {
  async execute(_: GetMyNotificationsQuery, context: ExecutionContext): Promise<IResult<NotificationsView>> {
    const by = requireSignedIn(context, 'Notifications');
    if (by.isFailure()) return Result.fail(by.error);
    return Result.ok(await this.queries.listFor(by.data.value, NOTIFICATIONS_LISTED));
  }
}
