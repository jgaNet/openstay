import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { InMemoryOutbox } from '@Architecture/Infrastructure/Outbox/InMemoryOutbox';
import { InMemoryUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork';
import { Role } from '@SharedKernel/Domain';

import { PassportPhotoFetch } from '@Contexts/Accounts/Application/Ports/IPassportPhotoSource';
import { TravellerPassport } from '@Contexts/Accounts/Domain/Passport/TravellerPassport';

import { SetPassportPhotoFromUrlCommandEvent } from './SetPassportPhotoFromUrlCommandEvent';
import { SetPassportPhotoFromUrlCommandHandler } from './SetPassportPhotoFromUrlCommandHandler';

const NOW = new Date('2026-12-22T10:00:00.000Z');
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

function setup(answer: PassportPhotoFetch) {
  const unitOfWork = new InMemoryUnitOfWork([], new InMemoryOutbox());
  const fetched: { url: string; inTransaction: boolean }[] = [];
  const saved: TravellerPassport[] = [];
  const kept: string[] = [];
  const handler = new SetPassportPhotoFromUrlCommandHandler(
    { findByAccount: async () => null, save: async (it: TravellerPassport) => (saved.push(it), Result.ok()) } as never,
    { put: async (id: string) => void kept.push(id), delete: async () => undefined },
    { normalise: async ({ bytes }) => Result.ok({ bytes, type: 'image/jpeg' as const, width: 1, height: 1 }) },
    {
      fetch: async url => {
        fetched.push({ url, inTransaction: unitOfWork.hasActiveTransaction() });
        return answer;
      },
    },
    () => NOW,
  );
  const run = (by?: string) => {
    const bus = new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => NOW });
    const context = new ExecutionContext({
      traceId: 'trace',
      auth: by ? { subjectId: by, role: Role.USER } : {},
      eventBus: bus,
      unitOfWork,
    });
    return handler.handle(
      bus.publish(SetPassportPhotoFromUrlCommandEvent.set({ url: 'https://img.example/me.jpg' }), context),
    );
  };
  return { run, fetched, saved, kept };
}

describe('SetPassportPhotoFromUrlCommandHandler, fetching the address (ADR 205)', () => {
  it('fetches the address before the transaction opens, never inside it, and keeps the photo', async () => {
    const { run, fetched, saved, kept } = setup({ bytes: JPEG });

    const operation = await run('traveller-1');

    expect(operation.status).toBe('SUCCESS');
    expect(fetched).toEqual([{ url: 'https://img.example/me.jpg', inTransaction: false }]);
    expect(saved).toHaveLength(1);
    expect(kept).toHaveLength(1);
  });

  it('answers the refusal of the address by name, keeping nothing, and fetches nothing for nobody signed in', async () => {
    const refused = setup({ refused: 'unreachable', reason: 'the address answered 404' });
    const operation = await refused.run('traveller-1');
    expect(operation.status).toBe('ERROR');
    expect((operation.result?.error as { type: string }).type).toBe('PassportPhotoUnreachable');
    expect(refused.saved).toEqual([]);

    const nobody = setup({ bytes: JPEG });
    expect((await nobody.run()).status).toBe('ERROR');
    expect(nobody.fetched).toEqual([]);
  });
});
