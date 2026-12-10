import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { MessageSentIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/MessagingIntegrationEvents';

import { MessageSentIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/MessageSentIntegrationEventHandler';
import { MessageNoticeOwing } from '@Contexts/Notifications/Domain/MessageNotice/MessageNoticeOwing';
import { PostgresNoticeWindows } from '@Contexts/Notifications/Infrastructure/PostgresNoticeWindows';
import { PostgresNoticePreferences } from '@Contexts/Notifications/Infrastructure/PostgresNoticePreferences';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

/** Messaging's sent message, as the integration event carries it. */
const sent = (messageId: string, senderId: string) =>
  MessageSentIntegrationEvent.set({
    messageId,
    conversationId: 'conversation-1',
    senderId,
    travellerId: 'traveller-1',
    hostId: 'host-1',
  });

describe('a sent message reaches Notifications as the notice of the other side', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let handler: MessageSentIntegrationEventHandler;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'message-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    handler = new MessageSentIntegrationEventHandler(
      new MessageNoticeOwing(
        new PostgresNoticeWindows(database),
        notices,
        new PostgresNoticePreferences(database),
        { languageOf: async () => 'en' },
        900,
      ),
      () => new Date(),
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    await database.migrate();
  });

  afterEach(() => database.close());

  const handle = (event: ReturnType<typeof sent>) => handler.handle(bus.publish(event, context()));

  it('owes the host one notice when the traveller writes, kept with the message it answers', async () => {
    const done = await handle(sent('message-1', 'traveller-1'));

    expect(done.status).toBe('SENT');
    const [owed] = await notices.findOwed();
    expect(owed.body).toEqual({ kind: 'message', accountId: 'host-1', conversationId: 'conversation-1', lang: 'en' });
  });

  it('owes nothing for the same message handled again, as a restart redelivers it', async () => {
    await handle(sent('message-1', 'traveller-1'));
    await handle(sent('message-1', 'traveller-1'));

    expect(await notices.findOwed()).toHaveLength(1);
  });

  it('owes nothing to the sender of the message, a host writing to the traveller and the traveller to the host only once', async () => {
    await handle(sent('message-1', 'host-1'));
    await handle(sent('message-2', 'host-1'));

    const owed = await notices.findOwed();
    expect(owed).toHaveLength(1);
    expect(owed[0].body).toEqual({
      kind: 'message',
      accountId: 'traveller-1',
      conversationId: 'conversation-1',
      lang: 'en',
    });
  });
});
