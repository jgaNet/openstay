import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { BookingSubject, INotificationSubjects } from '@Contexts/Notifications/Application/Ports/INotificationSubjects';
import { INotificationQueries } from '@Contexts/Notifications/Domain/Inbox/Ports/INotificationQueries';
import {
  ListedNotification,
  NotificationListing,
  NotificationsView,
  NotificationView,
} from '@Contexts/Notifications/Domain/Inbox/ReadModels';

export type GetMyNotificationsQuery = Record<string, never>;

/** How many notifications a screen is answered: the latest, newest first. */
export const NOTIFICATIONS_LISTED = 50;

/**
 * The signed-in account's latest notifications, newest first, each new or read, and how many are new; each with the listing and the
 * person it is about, read now (ADR 168): a booking's listing and its other side for the reader, or the listing a notice names.
 * Each booking and each listing is read once, however many notifications name it.
 */
export class GetMyNotificationsQueryHandler extends QueryHandler<
  INotificationQueries,
  GetMyNotificationsQuery,
  IResult<NotificationsView>
> {
  constructor(
    queries: INotificationQueries,
    private readonly subjects: INotificationSubjects,
  ) {
    super(queries);
  }

  async execute(_: GetMyNotificationsQuery, context: ExecutionContext): Promise<IResult<NotificationsView>> {
    const by = requireSignedIn(context, 'Notifications');
    if (by.isFailure()) return Result.fail(by.error);
    const reader = by.data.value;
    const listed = await this.queries.listFor(reader, NOTIFICATIONS_LISTED);

    const bookings = new Map<string, Promise<BookingSubject | null>>();
    const listings = new Map<string, Promise<NotificationListing | null>>();
    const once = <T>(seen: Map<string, Promise<T>>, key: string, read: () => Promise<T>): Promise<T> => {
      if (!seen.has(key)) seen.set(key, read());
      return seen.get(key)!;
    };
    const about = async (
      { bookingId, listingId }: Pick<ListedNotification, 'bookingId' | 'listingId'>,
      language: string,
    ): Promise<Pick<NotificationView, 'listing' | 'person'>> => {
      if (bookingId) {
        const subject = await once(bookings, `${bookingId} ${language}`, () =>
          this.subjects.ofBooking(bookingId, reader, language),
        );
        return { listing: subject?.listing ?? null, person: subject?.person ?? null };
      }
      if (listingId) {
        const listing = await once(listings, `${listingId} ${language}`, () =>
          this.subjects.ofListing(listingId, language),
        );
        return { listing, person: null };
      }
      return { listing: null, person: null };
    };

    const notifications = await Promise.all(
      listed.notifications.map(async ({ language, ...n }): Promise<NotificationView> => {
        const subject = await about(n, language);
        // A notice about a booking names its listing through it: the listing read is the one the inbox answers.
        return { ...n, listingId: n.listingId ?? subject.listing?.id ?? null, ...subject };
      }),
    );
    return Result.ok({ unread: listed.unread, notifications });
  }
}
