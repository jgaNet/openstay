import { ExecutionContext } from '@Architecture/Application';
import { Role } from '@SharedKernel/Domain';

import { INotificationSubjects } from '@Contexts/Notifications/Application/Ports/INotificationSubjects';
import { INotificationQueries } from '@Contexts/Notifications/Domain/Inbox/Ports/INotificationQueries';
import { ListedNotification } from '@Contexts/Notifications/Domain/Inbox/ReadModels';

import { GetMyNotificationsQueryHandler } from './GetMyNotificationsQueryHandler';

const context = (id?: string) =>
  ({ auth: id ? { subjectId: id, role: Role.USER } : {} }) as unknown as ExecutionContext;

const listed = (id: string, about: Partial<ListedNotification>): ListedNotification => ({
  id,
  kind: 'booking-requested',
  title: 'Booking request',
  body: 'A traveller asks to book your place.',
  url: '/en/request/',
  at: '2026-12-17T10:00:00.000Z',
  unread: true,
  bookingId: null,
  listingId: null,
  language: 'en',
  ...about,
});

const queries: INotificationQueries = {
  listFor: async () => ({
    unread: 3,
    notifications: [
      listed('n1', { bookingId: 'b1' }),
      listed('n2', { bookingId: 'b1', kind: 'stay-paid' }),
      listed('n3', { listingId: 'l2', kind: 'calendar-conflict' }),
      listed('n4', { kind: 'welcome' }),
      listed('n5', { bookingId: 'gone' }),
    ],
  }),
};

describe('GetMyNotificationsQueryHandler (ADR 168)', () => {
  it('answers each notification with the listing and the other side it is about, each subject read once', async () => {
    const asked: string[] = [];
    const subjects: INotificationSubjects = {
      ofBooking: async (bookingId, readerId, language) => {
        asked.push(`booking ${bookingId} ${readerId} ${language}`);
        if (bookingId !== 'b1') return null;
        return {
          listing: { id: 'l1', title: 'Cabane du port', photo: 'https://img.test/l1.jpg' },
          person: { name: 'Marie D.', role: 'traveller' },
        };
      },
      ofListing: async (listingId, language) => {
        asked.push(`listing ${listingId} ${language}`);
        return { id: listingId, title: 'Studio', photo: null };
      },
      ofConversation: async () => null,
    };
    const answer = await new GetMyNotificationsQueryHandler(queries, subjects).handle({}, context('host-1'));

    expect(answer.data!.unread).toBe(3);
    const about = answer.data!.notifications.map(({ id, bookingId, listingId, listing, person }) => ({
      id,
      bookingId,
      listingId,
      listing,
      person,
    }));
    expect(about).toEqual([
      {
        id: 'n1',
        bookingId: 'b1',
        listingId: 'l1',
        listing: { id: 'l1', title: 'Cabane du port', photo: 'https://img.test/l1.jpg' },
        person: { name: 'Marie D.', role: 'traveller' },
      },
      {
        id: 'n2',
        bookingId: 'b1',
        listingId: 'l1',
        listing: { id: 'l1', title: 'Cabane du port', photo: 'https://img.test/l1.jpg' },
        person: { name: 'Marie D.', role: 'traveller' },
      },
      { id: 'n3', bookingId: null, listingId: 'l2', listing: { id: 'l2', title: 'Studio', photo: null }, person: null },
      { id: 'n4', bookingId: null, listingId: null, listing: null, person: null },
      { id: 'n5', bookingId: 'gone', listingId: null, listing: null, person: null },
    ]);
    // The language the notice was owed in is the store's, never answered.
    expect(answer.data!.notifications.every(n => !('language' in n))).toBe(true);
    expect(asked.sort()).toEqual(['booking b1 host-1 en', 'booking gone host-1 en', 'listing l2 en']);
  });

  it('refuses a caller who is not signed in', async () => {
    const none: INotificationSubjects = {
      ofBooking: async () => null,
      ofListing: async () => null,
      ofConversation: async () => null,
    };
    expect((await new GetMyNotificationsQueryHandler(queries, none).handle({}, context())).error?.type).toBe(
      'NotAllowed',
    );
  });
});
