import { EventEmitter } from 'events';
import { expect } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { openEphemeralDatabase } from '@Architecture/Infrastructure/Postgres/ephemeral';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { PostgresUnitOfWork } from '@Architecture/Infrastructure/Postgres/PostgresUnitOfWork';
import { TermsAnnouncedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { TermsAnnouncedIntegrationEventHandler } from '@Contexts/Notifications/Application/Events/TermsAnnouncedIntegrationEventHandler';
import { TermsNoticeOwing } from '@Contexts/Notifications/Domain/TermsNotice/TermsNoticeOwing';
import { noticeEmail } from '@Contexts/Notifications/Infrastructure/NoticeEmails';
import { notificationWordsOf } from '@Contexts/Notifications/Infrastructure/NotificationWording';
import { PostgresNotices } from '@Contexts/Notifications/Infrastructure/PostgresNotices';

const NOW = new Date('2026-12-16T10:00:00Z');

/** Accounts' word that version 2027.1 of the terms, taking effect on 31 December, was announced to an account. */
const announced = (accountId: string) =>
  TermsAnnouncedIntegrationEvent.set({
    termsId: 'terms-1',
    version: '2027.1',
    accountId,
    effectiveAt: '2026-12-31T10:00:00.000Z',
  });

describe('a new version of the terms announced to an account reaches Notifications (terms, article 4.2)', () => {
  let database: PostgresDatabase;
  let notices: PostgresNotices;
  let handler: TermsAnnouncedIntegrationEventHandler;
  let bus: InMemoryEventBus;

  const context = () =>
    new ExecutionContext({
      traceId: 'terms-notices',
      auth: {},
      eventBus: bus,
      unitOfWork: new PostgresUnitOfWork(database),
    });

  beforeEach(async () => {
    database = await openEphemeralDatabase();
    notices = new PostgresNotices(database);
    handler = new TermsAnnouncedIntegrationEventHandler(
      new TermsNoticeOwing(notices, { languageOf: async accountId => (accountId === 'account-fr' ? 'fr' : 'en') }),
    );
    bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    await database.migrate();
  });

  afterEach(() => database.close());

  const handle = (event: ReturnType<typeof announced>) => handler.handle(bus.publish(event, context()));
  const owed = async () => notices.findOwed();

  it('owes the account one notice, in its language, which says the version and when it takes effect', async () => {
    const done = await handle(announced('account-fr'));

    expect(done.status).toBe('SENT');
    const all = await owed();
    expect(all.map(each => each.body)).toEqual([
      {
        kind: 'terms-announced',
        accountId: 'account-fr',
        termsVersion: '2027.1',
        effectiveAt: '2026-12-31T10:00:00.000Z',
        lang: 'fr',
      },
    ]);
  });

  it('owes nothing new when the same word comes again', async () => {
    await handle(announced('account-en'));
    await handle(announced('account-en'));
    expect(await owed()).toHaveLength(1);
  });

  it('words the notice for the inbox and the email, in French and in English, with the page of the terms', async () => {
    await handle(announced('account-fr'));
    await handle(announced('account-en'));
    const [fr, en] = (await owed()).map(each => ({ id: each._id.value, ...each.body }));

    expect(notificationWordsOf(fr)).toEqual({
      title: 'Nouvelles conditions d’utilisation',
      body: 'La version 2027.1 des conditions d’utilisation s’appliquera le 31 décembre 2026.',
      url: '/terms/',
    });
    expect(notificationWordsOf(en)).toEqual({
      title: 'New terms of use',
      body: 'Version 2027.1 of the terms of use takes effect on 31 December 2026.',
      url: '/en/terms/',
    });

    const frEmail = noticeEmail(fr, 'https://akoste.example');
    expect(frEmail.subject).toBe('Nouvelles conditions d’utilisation\u00A0: version 2027.1');
    expect(frEmail.text).toContain('à partir du 31 décembre 2026');
    expect(frEmail.text).toContain('https://akoste.example/terms/');
    const enEmail = noticeEmail(en, 'https://akoste.example');
    expect(enEmail.subject).toBe('New terms of use: version 2027.1');
    expect(enEmail.text).toContain('takes effect on 31 December 2026');
    expect(enEmail.text).toContain('https://akoste.example/en/terms/');
  });
});
