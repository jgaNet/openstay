import { expect } from '@jest/globals';

import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { CalendarConflictNoticeOwing } from '@Contexts/Notifications/Domain/CalendarConflictNotice/CalendarConflictNoticeOwing';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

const conflict = (overrides: { id?: string; bookingId?: string; uid?: string } = {}) => ({
  id: 'conflict-1',
  kind: 'calendar-conflict' as const,
  hostId: 'host-1',
  bookingId: 'booking-1',
  listingId: 'listing-1',
  url: 'https://calendars.example/abc.ics',
  uid: 'event-1@other-site',
  from: '2027-07-10',
  to: '2027-07-13',
  ...overrides,
});

describe('a calendar conflict owes the host one notice under the conflict id, once, and no preference reaches it', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let owing: CalendarConflictNoticeOwing;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    owing = new CalendarConflictNoticeOwing(notices, { languageOf: async () => 'fr' });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('makes the notice under the conflict id, with the calendar, the event, the nights and the host language', async () => {
    const owed = await owing.owe(conflict());

    expect(owed.data?._id.value).toBe('conflict-1');
    expect(owed.data?.body).toEqual({
      kind: 'calendar-conflict',
      hostId: 'host-1',
      bookingId: 'booking-1',
      listingId: 'listing-1',
      url: 'https://calendars.example/abc.ics',
      uid: 'event-1@other-site',
      from: '2027-07-10',
      to: '2027-07-13',
      lang: 'fr',
    });
    const [stored] = await notices.findOwed();
    expect(stored.body).toEqual(owed.data?.body);
  });

  it('owes nothing for a conflict whose notice is already made, as a sweep or a restart announces it again', async () => {
    await owing.owe(conflict());
    const again = await owing.owe(conflict());

    expect(again.isSuccess()).toBe(true);
    expect(again.data).toBeNull();
    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('owes one notice per conflict when two events share nights with the same booking', async () => {
    await owing.owe(conflict({ id: 'conflict-1', uid: 'event-1@other-site' }));
    await owing.owe(conflict({ id: 'conflict-2', uid: 'event-2@other-site' }));

    expect((await notices.findOwed()).map(notice => notice.toSnapshot().id)).toEqual(['conflict-1', 'conflict-2']);
  });

  it('is owed although the host has turned off every switchable kind of notice', async () => {
    const preferences = new PostgresNoticePreferences(database);
    const turned = NoticePreferences.defaultsFor('host-1');
    turned.set({ 'booking-confirmed': false, 'booking-requested': false, message: false });
    await preferences.save(turned);

    const owed = await owing.owe(conflict());

    expect(owed.data?._id.value).toBe('conflict-1');
  });
});
