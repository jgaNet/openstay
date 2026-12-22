import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { IResult, Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { GetProviderRequestsInFlightQueryHandler } from '@Contexts/Payments/Application/Queries/GetProviderRequestsInFlight/GetProviderRequestsInFlightQueryHandler';
import { ProviderRequest } from '@Contexts/Payments/Domain/ProviderRequest/ProviderRequest';

import { ReleaseProviderRequestCommandEvent } from './ReleaseProviderRequestCommandEvent';
import { ReleaseProviderRequestCommandHandler } from './ReleaseProviderRequestCommandHandler';

const NOW = new Date('2026-12-22T10:00:00.000Z');
const administrators = { isAdministrator: async (id: string) => id === 'admin-1' };
const context = (id?: string) =>
  ({
    auth: id ? { subjectId: id, role: Role.USER } : {},
    traceId: 'trace',
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;

function setup(held: boolean | null) {
  const saved: ProviderRequest[] = [];
  const requests = {
    findByKey: async (key: string) =>
      held === null
        ? null
        : ProviderRequest.fromSnapshot({
            key,
            version: 1,
            outcome: held ? 'held' : 'ambiguous',
            held,
            releasedBy: null,
            releasedAt: null,
          }),
    save: async (request: ProviderRequest): Promise<IResult<undefined>> => (saved.push(request), Result.ok()),
  };
  return { handler: new ReleaseProviderRequestCommandHandler(requests, administrators, () => NOW), saved };
}
const release = (key = 'refund:1') => ReleaseProviderRequestCommandEvent.set({ key });

describe('ReleaseProviderRequest (ADR 206)', () => {
  it('releases a held request for an administrator, and saves it released', async () => {
    const { handler, saved } = setup(true);
    const result = await handler.execute(release(), context('admin-1'));

    expect(result.data).toEqual({ key: 'refund:1', released: true });
    expect(saved[0].toSnapshot()).toMatchObject({ outcome: 'released', releasedBy: 'admin-1' });
  });

  it('refuses a request that is not held, and one under no key, saving nothing', async () => {
    const notHeld = setup(false);
    expect((await notHeld.handler.execute(release(), context('admin-1'))).error).toMatchObject({
      type: 'ProviderRequestNotHeld',
    });
    expect(notHeld.saved).toEqual([]);

    const none = setup(null);
    expect((await none.handler.execute(release(), context('admin-1'))).error).toMatchObject({ type: 'NotFound' });
  });

  it('is refused to anyone who is not an administrator, before anything is read', async () => {
    const { handler, saved } = setup(true);
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const signedIn = new ExecutionContext({
      traceId: 'trace',
      auth: { subjectId: 'host-1', role: Role.USER },
      eventBus: bus,
    });

    const operation = await handler.handle(bus.publish(release(), signedIn));

    expect(operation.status).toBe('ERROR');
    expect((operation.result?.error as { type: string }).type).toBe('NotAllowed');
    expect(saved).toEqual([]);
  });
});

describe('GetProviderRequestsInFlight (ADR 206)', () => {
  const queries = { inFlight: async () => [] };
  it('answers the requests with no certain answer to an administrator, and refuses anyone else', async () => {
    const handler = new GetProviderRequestsInFlightQueryHandler(queries, administrators);
    expect((await handler.execute(undefined, context('admin-1'))).data).toEqual({ requests: [] });
    expect((await handler.execute(undefined, context('host-1'))).error).toMatchObject({ type: 'NotAnAdministrator' });
  });
});
