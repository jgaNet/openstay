import { expect } from '@jest/globals';

import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { EmailVerificationNoticeOwing } from '@Contexts/Notifications/Domain/EmailVerificationNotice/EmailVerificationNoticeOwing';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';

const request = (overrides: { id?: string; code?: string } = {}) => ({
  id: 'verification-1',
  kind: 'email-verification' as const,
  accountId: 'account-1',
  email: 'owner@example.com',
  code: '042917',
  ...overrides,
});

describe('a request for an email code owes its account one notice, under the request id, whatever the preferences', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let owing: EmailVerificationNoticeOwing;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    owing = new EmailVerificationNoticeOwing(notices, { languageOf: async () => 'en' });
    await database.migrate();
  });

  afterEach(() => database.close());

  it('makes the notice under the request id, with the code and the address it was asked for', async () => {
    const owed = await owing.owe(request());

    expect(owed.data?._id.value).toBe('verification-1');
    expect(owed.data?.body).toEqual({
      kind: 'email-verification',
      accountId: 'account-1',
      email: 'owner@example.com',
      code: '042917',
      lang: 'en',
    });
    const stored = await notices.findOwed();
    expect(stored.map(notice => notice.toSnapshot())).toEqual([
      expect.objectContaining({ id: 'verification-1', kind: 'email-verification', code: '042917', version: 1 }),
    ]);
  });

  it('is sent although the account has turned off every switchable kind of notice', async () => {
    const preferences = new PostgresNoticePreferences(database);
    const turned = NoticePreferences.defaultsFor('account-1');
    turned.set({ 'booking-confirmed': false, 'booking-requested': false, message: false });
    await preferences.save(turned);

    const owed = await owing.owe(request());

    expect(owed.data?._id.value).toBe('verification-1');
    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('owes nothing new for a request it has already made a notice for, even after a crash that lost the reaction', async () => {
    await owing.owe(request());
    const again = await owing.owe(request());

    expect(again.isSuccess()).toBe(true);
    expect(again.data).toBeNull();
    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('makes a notice for each request, each with its own code', async () => {
    await owing.owe(request());
    await owing.owe(request({ id: 'verification-2', code: '771203' }));

    const stored = (await notices.findOwed()).map(notice => notice.toSnapshot());
    expect(stored.map(snapshot => [snapshot.id, (snapshot as { code: string }).code])).toEqual([
      ['verification-1', '042917'],
      ['verification-2', '771203'],
    ]);
  });
});
