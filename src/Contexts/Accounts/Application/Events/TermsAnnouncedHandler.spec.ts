import { EventEmitter } from 'events';

import { jest } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { Event } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { TermsAnnouncedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/AccountIntegrationEvents';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { TermsAnnouncedEvent } from '@Contexts/Accounts/Domain/Terms/TermsVersion';

import { TermsAnnouncedHandler } from './TermsAnnouncedHandler';

/** A version of the terms announced before it takes effect is told to every open account, once each (terms, article 4.2). */
describe('TermsAnnouncedHandler', () => {
  it('tells every open account, in Accounts’ published language, which version takes effect and when', async () => {
    const eventBus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
    const published = jest.spyOn(eventBus, 'publish');
    const context = new ExecutionContext({ traceId: 'trace', auth: { subjectId: 'admin-1', role: 'USER' }, eventBus });
    const accounts = { findOpenAccountIds: async () => ['account-1', 'account-2'] } as unknown as IAccountQueries;

    const done = await new TermsAnnouncedHandler(accounts).execute(
      TermsAnnouncedEvent.set({
        termsId: 'terms-1',
        version: '2027.1',
        effectiveAt: '2026-12-31T10:00:00.000Z',
        replaces: '2026.1',
      }),
      context,
    );

    expect(done.isSuccess()).toBe(true);
    expect(published.mock.calls.map(([event]) => event as Event<unknown>)).toEqual(
      ['account-1', 'account-2'].map(accountId =>
        TermsAnnouncedIntegrationEvent.set({
          termsId: 'terms-1',
          version: '2027.1',
          accountId,
          effectiveAt: '2026-12-31T10:00:00.000Z',
        }),
      ),
    );
  });
});
