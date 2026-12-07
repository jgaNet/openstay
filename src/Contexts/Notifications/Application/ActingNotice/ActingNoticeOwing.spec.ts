import { expect } from '@jest/globals';

import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { ActingNoticeOwing } from '@Contexts/Notifications/Domain/ActingNotice/ActingNoticeOwing';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';

const start = (overrides: { id?: string } = {}) => ({
  id: 'session-1',
  kind: 'administrator-acting' as const,
  accountId: 'account-1',
  startedAt: '2026-12-07T10:00:00.000Z',
  endsAt: '2026-12-07T11:00:00.000Z',
  reason: 'Add the settings to the example listings, at your request',
  ...overrides,
});

describe('each start of an administrator acting on an account owes the account one notice, in its language, whatever its preferences (ADR 124)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let owing: ActingNoticeOwing;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    owing = new ActingNoticeOwing(notices, { languageOf: async () => 'fr' });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('makes the notice under the session’s id, with when, why and the account’s language, and keeps it as it was', async () => {
    const owed = await owing.owe(start());

    expect(owed.data?._id.value).toBe('session-1');
    expect(owed.data?.body).toEqual({
      kind: 'administrator-acting',
      accountId: 'account-1',
      startedAt: '2026-12-07T10:00:00.000Z',
      endsAt: '2026-12-07T11:00:00.000Z',
      reason: 'Add the settings to the example listings, at your request',
      lang: 'fr',
    });
    const stored = await notices.findOwed();
    expect(stored.map(notice => notice.toSnapshot())).toEqual([
      {
        id: 'session-1',
        kind: 'administrator-acting',
        accountId: 'account-1',
        startedAt: '2026-12-07T10:00:00.000Z',
        endsAt: '2026-12-07T11:00:00.000Z',
        reason: 'Add the settings to the example listings, at your request',
        lang: 'fr',
        acceptedAt: null,
        version: 1,
      },
    ]);
  });

  it('is owed although the account has turned off every switchable kind of notice', async () => {
    const preferences = new PostgresNoticePreferences(database);
    const turned = NoticePreferences.defaultsFor('account-1');
    turned.set({ 'booking-confirmed': false, 'booking-requested': false, message: false });
    await preferences.save(turned);

    expect((await owing.owe(start())).data?._id.value).toBe('session-1');
  });

  it('owes nothing new for a start it has already made a notice for, and one for each new start', async () => {
    await owing.owe(start());
    const again = await owing.owe(start());
    await owing.owe(start({ id: 'session-2' }));

    expect(again.isSuccess()).toBe(true);
    expect(again.data).toBeNull();
    expect((await notices.findOwed()).map(notice => notice._id.value)).toEqual(['session-1', 'session-2']);
  });
});
