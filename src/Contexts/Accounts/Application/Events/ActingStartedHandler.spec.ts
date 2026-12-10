import { EventEmitter } from 'events';

import { jest } from '@jest/globals';

import { ExecutionContext } from '@Architecture/Application';
import { Event } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { AdministratorActingStartedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ActingIntegrationEvents';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { ActingEndedEvent, ActingStartedEvent } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionEvents';

import { ActingEndedHandler } from './ActingEndedHandler';
import { ActingStartedHandler } from './ActingStartedHandler';

/**
 * What an administrator's acting means to the others (ADR 125): its start is told to Notifications, for the account's email, and
 * to Backoffice, for the audit log; its end to Backoffice. The audit entries carry the reason as their note.
 */
const REASON = 'The owner asked us to fix the settings of their listings';

function context() {
  const eventBus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() });
  const published = jest.spyOn(eventBus, 'publish');
  return {
    context: new ExecutionContext({ traceId: 'trace', auth: { subjectId: 'admin-1', role: 'USER' }, eventBus }),
    events: () => published.mock.calls.map(([event]) => event as Event<unknown>),
  };
}

describe('ActingStartedHandler and ActingEndedHandler', () => {
  it('tells the start to the account’s notice and to the audit log, the reason as the note', async () => {
    const { context: ctx, events } = context();

    const done = await new ActingStartedHandler().execute(
      ActingStartedEvent.set({
        sessionId: 'session-1',
        administratorId: 'admin-1',
        accountId: 'host-1',
        reason: REASON,
        startedAt: '2026-12-07T10:00:00.000Z',
        endsAt: '2026-12-07T11:00:00.000Z',
      }),
      ctx,
    );

    expect(done.isSuccess()).toBe(true);
    expect(events()).toEqual([
      AdministratorActingStartedIntegrationEvent.set({
        id: 'session-1',
        accountId: 'host-1',
        reason: REASON,
        startedAt: '2026-12-07T10:00:00.000Z',
        endsAt: '2026-12-07T11:00:00.000Z',
      }),
      AdministratorDecidedIntegrationEvent.set({
        action: 'acting-started',
        subjectId: 'host-1',
        adminId: 'admin-1',
        note: REASON,
        at: '2026-12-07T10:00:00.000Z',
      }),
    ]);
  });

  it('tells the end to the audit log, the reason as the note', async () => {
    const { context: ctx, events } = context();

    await new ActingEndedHandler().execute(
      ActingEndedEvent.set({
        sessionId: 'session-1',
        administratorId: 'admin-1',
        accountId: 'host-1',
        reason: REASON,
        endedAt: '2026-12-07T10:30:00.000Z',
      }),
      ctx,
    );

    expect(events()).toEqual([
      AdministratorDecidedIntegrationEvent.set({
        action: 'acting-ended',
        subjectId: 'host-1',
        adminId: 'admin-1',
        note: REASON,
        at: '2026-12-07T10:30:00.000Z',
      }),
    ]);
  });
});
