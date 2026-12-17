import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import {
  AccountReinstatedIntegrationEvent,
  AccountSuspendedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';
import { ListingReinstatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ListingIntegrationEvents';
import {
  ModerationDecidedIntegrationEvent,
  ModerationDecidedPayload,
} from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { AccountReinstatedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/AccountReinstatedIntegrationEventHandler';
import { AccountSuspendedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/AccountSuspendedIntegrationEventHandler';
import { ListingReinstatedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/ListingReinstatedIntegrationEventHandler';
import { ModerationDecidedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/ModerationDecidedIntegrationEventHandler';
import { ModerationNoticeOwing } from '@Contexts/Notifications/Domain/ModerationNotice/ModerationNoticeOwing';
import { noticeEmail, recipientOf } from '@Contexts/Notifications/Infrastructure/NoticeEmails';
import { notificationWordsOf } from '@Contexts/Notifications/Infrastructure/NotificationWording';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

const NOW = new Date('2026-12-16T10:00:00Z');

const decided = (overrides: Partial<ModerationDecidedPayload> = {}) =>
  ModerationDecidedIntegrationEvent.set({
    reportId: 'report-1',
    kind: 'message',
    subjectId: 'message-1',
    outcome: 'upheld',
    ownerId: 'owner-fr',
    reporterIds: ['reporter-en', 'reporter-2'],
    note: 'Insults towards the host',
    at: '2026-12-16T10:00:00.000Z',
    appealUntil: '2027-06-16T10:00:00.000Z',
    ...overrides,
  });

describe('a moderation decision, a suspension and a reinstatement reach the people they concern (ADR 154)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let owing: ModerationNoticeOwing;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'moderation-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    owing = new ModerationNoticeOwing(notices, { languageOf: async id => (id.endsWith('-fr') ? 'fr' : 'en') });
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    await database.migrate();
  });

  afterEach(() => database.close());

  const decide = (event: ReturnType<typeof decided>) =>
    new ModerationDecidedIntegrationEventHandler(owing).handle(bus.publish(event, context()));
  const owed = async () =>
    (await notices.findOwed()).map(each => ({ id: each._id.value, ...each.body }) as Parameters<typeof noticeEmail>[0]);
  const accountOf = (notice: Parameters<typeof noticeEmail>[0]) => recipientOf(notice).accountId;

  it('tells each reporter the outcome without the note, and the owner what was taken, why, and until when to appeal', async () => {
    expect((await decide(decided())).status).toBe('SENT');
    const all = await owed();

    expect(all.map(each => ({ ...each, id: undefined }))).toEqual([
      expect.objectContaining({
        accountId: 'reporter-en',
        role: 'reporter',
        note: null,
        appealUntil: null,
        lang: 'en',
      }),
      expect.objectContaining({ accountId: 'reporter-2', role: 'reporter', note: null }),
      expect.objectContaining({
        kind: 'moderation-decided',
        accountId: 'owner-fr',
        role: 'owner',
        reportId: 'report-1',
        subject: 'message',
        outcome: 'upheld',
        note: 'Insults towards the host',
        appealUntil: '2027-06-16T10:00:00.000Z',
        lang: 'fr',
      }),
    ]);

    const [reporter, , owner] = all;
    const reporterEmail = noticeEmail(reporter, 'https://akoste.example');
    expect(reporterEmail.subject).toBe('Your report was reviewed');
    expect(reporterEmail.text).not.toContain('Insults');
    expect(recipientOf(reporter)).toEqual({ accountId: 'reporter-en' });

    const ownerEmail = noticeEmail(owner, 'https://akoste.example');
    expect(ownerEmail.subject).toBe('Une décision de modération vous concerne');
    expect(ownerEmail.text).toContain('Votre message a été masqué');
    expect(ownerEmail.text).toContain('Insults towards the host');
    expect(ownerEmail.text).toContain('jusqu’au 16 juin 2027');
    expect(ownerEmail.text).toContain('https://akoste.example/appeal/?report=report-1');
    expect(notificationWordsOf(owner)).toEqual({
      title: 'Une décision de modération vous concerne',
      body: 'Votre message a été masqué aux deux participants de la conversation.',
      url: '/appeal/?report=report-1',
    });
  });

  it('owes nothing new when the same word comes again', async () => {
    await decide(decided());
    await decide(decided());
    expect(await owed()).toHaveLength(3);
  });

  it('tells the owner nothing of a dismissal, and a reporter who is the owner only as the owner', async () => {
    await decide(decided({ outcome: 'dismissed', appealUntil: null }));
    expect((await owed()).map(accountOf)).toEqual(['reporter-en', 'reporter-2']);

    await decide(decided({ reportId: 'report-2', reporterIds: ['owner-fr'] }));
    expect((await owed()).filter(each => 'reportId' in each && each.reportId === 'report-2')).toEqual([
      expect.objectContaining({ accountId: 'owner-fr', role: 'owner' }),
    ]);
  });

  it('tells an owner the subject is not known of nothing, and the answer of an appeal to owner and reporters', async () => {
    await decide(decided({ ownerId: null, appealUntil: null, reporterIds: ['reporter-en'] }));
    expect((await owed()).map(accountOf)).toEqual(['reporter-en']);

    await decide(
      decided({ reportId: 'report-3', kind: 'passport-photo', outcome: 'appeal-reversed', appealUntil: null }),
    );
    const answered = (await owed()).filter(each => 'reportId' in each && each.reportId === 'report-3');
    expect(answered.map(accountOf)).toEqual(['reporter-en', 'reporter-2', 'owner-fr']);
    const owner = answered[2];
    const email = noticeEmail(owner, 'https://akoste.example');
    expect(email.subject).toBe('Votre contestation a été examinée');
    expect(email.text).toContain('la décision prise sur la photo de votre passeport est annulée');
    expect(email.text).toContain('vous pouvez en ajouter une à nouveau');
    expect(email.text).toContain('Insults towards the host');
    const reporter = noticeEmail(answered[0], 'https://akoste.example');
    expect(reporter.text).toContain('the decision is reversed');
    expect(reporter.text).not.toContain('Insults');
  });

  it('tells the holder of a suspended account the reason, and of a reinstated one the note; an older fact owes nothing', async () => {
    await new AccountSuspendedIntegrationEventHandler(owing).handle(
      bus.publish(AccountSuspendedIntegrationEvent.set({ accountId: 'holder-fr' }), context()),
    );
    expect(await owed()).toEqual([]);

    const suspended = AccountSuspendedIntegrationEvent.set({
      accountId: 'holder-fr',
      reason: 'Payments asked outside Akoste',
      at: '2026-12-16T10:00:00.000Z',
    });
    await new AccountSuspendedIntegrationEventHandler(owing).handle(bus.publish(suspended, context()));
    await new AccountSuspendedIntegrationEventHandler(owing).handle(bus.publish(suspended, context()));
    await new AccountReinstatedIntegrationEventHandler(owing).handle(
      bus.publish(
        AccountReinstatedIntegrationEvent.set({
          accountId: 'holder-fr',
          note: 'Checked with the host',
          at: '2026-12-17T10:00:00.000Z',
        }),
        context(),
      ),
    );
    const [suspension, reinstatement] = await owed();
    expect(suspension).toMatchObject({ kind: 'account-suspended', reason: 'Payments asked outside Akoste' });
    expect(noticeEmail(suspension, 'https://akoste.example').text).toContain('Payments asked outside Akoste');
    expect(notificationWordsOf(reinstatement)?.title).toBe('Votre compte est rétabli');
    expect(noticeEmail(reinstatement, 'https://akoste.example').text).toContain('Checked with the host');
  });

  it('tells the host of a reinstated listing the note', async () => {
    await new ListingReinstatedIntegrationEventHandler(owing).handle(
      bus.publish(
        ListingReinstatedIntegrationEvent.set({
          listingId: 'listing-1',
          hostId: 'host-en',
          title: 'A flat by the harbour',
          note: 'The photos are of the place',
          at: '2026-12-16T10:00:00.000Z',
        }),
        context(),
      ),
    );
    const [notice] = await owed();
    expect(recipientOf(notice)).toEqual({ accountId: 'host-en' });
    const email = noticeEmail(notice, 'https://akoste.example');
    expect(email.subject).toBe('Your listing is reinstated');
    expect(email.text).toContain('“A flat by the harbour”');
    expect(email.text).toContain('The photos are of the place');
  });
});
