import { expect } from '@jest/globals';

import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { MessageNoticeOwing, SentMessage } from '@Contexts/Notifications/Domain/MessageNotice/MessageNoticeOwing';
import { NoticeOwing } from '@Contexts/Notifications/Domain/Notice/NoticeOwing';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { SwitchableNoticeValues } from '@Contexts/Notifications/Domain/Preferences/DTOs';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNoticeWindows } from '@Contexts/Notifications/Infrastructure/PostgresNoticeWindows';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

const start = new Date('2027-05-01T10:00:00Z');
const later = (seconds: number) => new Date(start.getTime() + seconds * 1000);

describe('a kind an account has turned off arises as nothing (request 75)', () => {
  let database: PostgresDatabase;
  let preferences: PostgresNoticePreferences;
  let notices: PostgresNotices;
  let windows: PostgresNoticeWindows;

  /** Changes an account's preferences the way the command does: loads them, sets the named kinds, saves them. */
  async function change(accountId: string, changes: Partial<SwitchableNoticeValues>) {
    const current = (await preferences.findByAccount(accountId)) ?? NoticePreferences.defaultsFor(accountId);
    expect(current.set(changes).isSuccess()).toBe(true);
    expect((await preferences.save(current)).isSuccess()).toBe(true);
  }

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    preferences = new PostgresNoticePreferences(database);
    notices = new PostgresNotices(database);
    windows = new PostgresNoticeWindows(database);
    await database.migrate();
  });

  afterEach(() => database.close());

  it('owes its host no booking notice while the kind is off, and owes one for a stay after it is on again', async () => {
    const owing = new NoticeOwing(notices, preferences, { languageOf: async () => 'en' });
    await change('host-1', { 'booking-confirmed': false });

    const refused = await owing.owe({ kind: 'booking-confirmed', hostId: 'host-1', bookingId: 'booking-1' });
    expect(refused.data).toBeNull();
    expect(await notices.findOwed()).toEqual([]);

    await change('host-1', { 'booking-confirmed': true });
    const owed = await owing.owe({ kind: 'booking-confirmed', hostId: 'host-1', bookingId: 'booking-2' });
    expect(owed.data?.body).toEqual({
      kind: 'booking-confirmed',
      hostId: 'host-1',
      bookingId: 'booking-2',
      lang: 'en',
    });
  });

  it('owes a traveller its cancellation notice whatever else it has turned off', async () => {
    const owing = new NoticeOwing(notices, preferences, { languageOf: async () => 'en' });
    await change('traveller-1', { message: false, 'booking-requested': false });

    const owed = await owing.owe({ kind: 'booking-cancelled', accountId: 'traveller-1', bookingId: 'booking-3' });
    expect(owed.data?.body).toEqual({
      kind: 'booking-cancelled',
      accountId: 'traveller-1',
      bookingId: 'booking-3',
      lang: 'en',
    });
  });

  it('opens no window for a message it does not owe, so the next message after the kind is on is sent', async () => {
    const owing = new MessageNoticeOwing(windows, notices, preferences, { languageOf: async () => 'en' }, 900);
    const message = (messageId: string): SentMessage => ({
      messageId,
      conversationId: 'conversation-1',
      senderId: 'traveller-1',
      travellerId: 'traveller-1',
      hostId: 'host-1',
    });
    await change('host-1', { message: false });

    expect((await owing.owe(message('message-1'), start)).data).toBeNull();
    expect(await windows.findFor('host-1', 'conversation-1')).toBeNull();

    await change('host-1', { message: true });
    const sent = await owing.owe(message('message-2'), later(60));
    expect(sent.data?.body).toEqual({
      kind: 'message',
      accountId: 'host-1',
      conversationId: 'conversation-1',
      lang: 'en',
    });
  });
});
