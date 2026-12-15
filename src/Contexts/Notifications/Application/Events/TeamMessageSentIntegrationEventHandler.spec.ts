import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { TeamMessageSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { TeamMessageSentIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/TeamMessageSentIntegrationEventHandler';
import { MessageNoticeOwing } from '@Contexts/Notifications/Domain/MessageNotice/MessageNoticeOwing';
import { NoticePreferences } from '@Contexts/Notifications/Domain/Preferences/NoticePreferences';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';
import { PostgresNoticeWindows } from '@Contexts/Notifications/Infrastructure/PostgresNoticeWindows';

const NOW = new Date('2027-03-01T10:00:00Z');

/** Messaging's message in a conversation with the Akoste team, as the integration event carries it. */
const written = (messageId: string, senderId: string, fromTeam: boolean) =>
  TeamMessageSentIntegrationEvent.set({
    messageId,
    conversationId: 'team-conversation-1',
    accountId: 'account-1',
    senderId,
    fromTeam,
  });

describe('a message to or from the Akoste team reaches Notifications (ADR 133, ADR 153)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let preferences: PostgresNoticePreferences;
  let handler: TeamMessageSentIntegrationEventHandler;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'team-message-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    preferences = new PostgresNoticePreferences(database);
    handler = new TeamMessageSentIntegrationEventHandler(
      new MessageNoticeOwing(
        new PostgresNoticeWindows(database),
        notices,
        preferences,
        { languageOf: async accountId => (accountId === 'admin-2' ? 'fr' : 'en') },
        900,
      ),
      { ids: async () => ['admin-1', 'admin-2'] },
      () => NOW,
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    await database.migrate();
  });

  afterEach(() => database.close());

  const handle = (event: ReturnType<typeof written>) => handler.handle(bus.publish(event, context()));
  const bodies = async () => (await notices.findOwed()).map(each => each.body);

  it('owes each administrator a notice when an account writes to the team, in each one’s language', async () => {
    const done = await handle(written('message-1', 'account-1', false));

    expect(done.status).toBe('SENT');
    expect(await bodies()).toEqual(
      expect.arrayContaining([
        { kind: 'team-message', accountId: 'admin-1', conversationId: 'team-conversation-1', lang: 'en' },
        { kind: 'team-message', accountId: 'admin-2', conversationId: 'team-conversation-1', lang: 'fr' },
      ]),
    );
    expect(await bodies()).toHaveLength(2);
  });

  it('tells each administrator once per window, and the account nothing of its own message', async () => {
    await handle(written('message-1', 'account-1', false));
    await handle(written('message-2', 'account-1', false));

    expect(await bodies()).toHaveLength(2);
    expect((await bodies()).every(body => body.kind === 'team-message')).toBe(true);
  });

  it('owes nothing to an administrator who turned message notices off, nor to the one who wrote', async () => {
    const off = NoticePreferences.defaultsFor('admin-2');
    off.set({ message: false });
    await preferences.save(off);

    await handle(written('message-1', 'admin-1', false));

    expect(await bodies()).toEqual([]);
  });

  it('owes the account the notice of a new message when the team writes, and no administrator anything', async () => {
    await handle(written('message-1', 'admin-1', true));

    expect(await bodies()).toEqual([
      { kind: 'message', accountId: 'account-1', conversationId: 'team-conversation-1', lang: 'en' },
    ]);
  });
});
