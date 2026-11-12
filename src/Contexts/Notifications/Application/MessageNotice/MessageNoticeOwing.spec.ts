import { expect } from '@jest/globals';

import { createEphemeralUrl, openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { PostgresNoticeWindows } from '@Contexts/Notifications/Infrastructure/PostgresNoticeWindows';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';
import { MessageNoticeOwing, SentMessage } from '@Contexts/Notifications/Domain/MessageNotice/MessageNoticeOwing';

const WINDOW_SECONDS = 900;
const start = new Date('2027-05-01T10:00:00Z');
const after = (seconds: number) => new Date(start.getTime() + seconds * 1000);

const message = (overrides: Partial<SentMessage> = {}): SentMessage => ({
  messageId: 'message-1',
  conversationId: 'conversation-1',
  senderId: 'traveller-1',
  travellerId: 'traveller-1',
  hostId: 'host-1',
  ...overrides,
});

/** One server's view of the same database: its own connection, its own repositories. */
function serverOn(database: PostgresDatabase) {
  return new MessageNoticeOwing(
    new PostgresNoticeWindows(database),
    new PostgresNotices(database),
    new PostgresNoticePreferences(database),
    { languageOf: async () => 'en' },
    WINDOW_SECONDS,
  );
}

describe('a new message tells the other side of its conversation, once per window', () => {
  let database: PostgresDatabase;
  let owing: MessageNoticeOwing;
  let notices: PostgresNotices;

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    owing = serverOn(database);
    await database.migrate();
  });

  afterEach(() => database.close());

  it('tells the host when the traveller writes, and the traveller when the host writes', async () => {
    const fromTraveller = await owing.owe(message(), start);
    const fromHost = await owing.owe(
      message({ messageId: 'message-2', conversationId: 'conversation-2', senderId: 'host-1' }),
      start,
    );

    expect(fromTraveller.data?.body).toEqual({
      kind: 'message',
      accountId: 'host-1',
      conversationId: 'conversation-1',
      lang: 'en',
    });
    expect(fromHost.data?.body).toEqual({
      kind: 'message',
      accountId: 'traveller-1',
      conversationId: 'conversation-2',
      lang: 'en',
    });
  });

  it('tells the traveller when a manager of the listing writes, and never tells the sender', async () => {
    const fromManager = await owing.owe(message({ messageId: 'm-3', senderId: 'manager-1' }), start);

    expect(fromManager.data?.body).toEqual({
      kind: 'message',
      accountId: 'traveller-1',
      conversationId: 'conversation-1',
      lang: 'en',
    });
    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('sends nothing for the messages of the window, and a new notice for the first one after it', async () => {
    const first = await owing.owe(message({ messageId: 'm-1' }), start);
    const during = await owing.owe(message({ messageId: 'm-2' }), after(WINDOW_SECONDS - 1));
    const atEnd = await owing.owe(message({ messageId: 'm-3' }), after(WINDOW_SECONDS));

    expect(first.data).not.toBeNull();
    expect(during.data).toBeNull();
    expect(atEnd.data).not.toBeNull();
    expect(await notices.findOwed()).toHaveLength(2);
  });

  it('keeps each account and each conversation to its own window', async () => {
    await owing.owe(message({ messageId: 'm-1', conversationId: 'conversation-1' }), start);

    const otherConversation = await owing.owe(message({ messageId: 'm-2', conversationId: 'conversation-2' }), start);
    const otherTraveller = await owing.owe(
      message({ messageId: 'm-3', senderId: 'host-1', travellerId: 'traveller-2' }),
      start,
    );

    expect(otherConversation.data).not.toBeNull();
    expect(otherTraveller.data?.body).toEqual({
      kind: 'message',
      accountId: 'traveller-2',
      conversationId: 'conversation-1',
      lang: 'en',
    });
  });

  it('owes nothing new for a message it has already decided, when the fact arrives again', async () => {
    await owing.owe(message({ messageId: 'm-1' }), start);

    const again = await owing.owe(message({ messageId: 'm-1' }), after(WINDOW_SECONDS * 3));

    expect(again.data).toBeNull();
    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('owes one notice when two servers decide two messages of one conversation at the same moment', async () => {
    const url = await createEphemeralUrl();
    const one = await PostgresDatabase.open(url);
    const two = await PostgresDatabase.open(url);
    const [serverOne, serverTwo] = [serverOn(one), serverOn(two)];
    await one.migrate();
    await two.migrate();

    try {
      const results = await Promise.all([
        serverOne.owe(message({ messageId: 'm-1' }), start),
        serverTwo.owe(message({ messageId: 'm-2' }), start),
      ]);

      // The second server either conflicts with the first (both read before either wrote), or reads after its commit and finds the
      // window already owed: a success that owes nothing new. Either way one notice is owed.
      const owed = results.filter(result => result.isSuccess() && result.data !== null);
      const conflicts = results.filter(result => result.isFailure());
      const alreadyOwed = results.filter(result => result.isSuccess() && result.data === null);
      expect(owed).toHaveLength(1);
      expect(conflicts.length + owed.length + alreadyOwed.length).toBe(results.length);
      expect(await new PostgresNotices(one).findOwed()).toHaveLength(1);
    } finally {
      await one.close();
      await two.close();
    }
  });
});
