import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';

import { AgentAccess } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccess';
import { IAgentAccesses } from '@Contexts/Accounts/Application/Ports/IAgentAccesses';
import { RevokeAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/RevokeAgentAccess/RevokeAgentAccessCommandEvent';
import { RevokeAgentAccessCommandHandler } from '@Contexts/Accounts/Application/Commands/RevokeAgentAccess/RevokeAgentAccessCommandHandler';

import { UseAgentAccessCommandEvent } from './UseAgentAccessCommandEvent';
import { UseAgentAccessCommandHandler, UsedAgentAccess } from './UseAgentAccessCommandHandler';

/**
 * A delegation through the handlers (ADR 104): the first call of a pair grants the access, a later one notes it, the account
 * revokes it once, and every call of the pair is refused from then on; nobody but the account revokes.
 */
const at = () => new Date('2026-11-29T10:00:00Z');

function accessesInMemory(): IAgentAccesses & { all: AgentAccess[] } {
  const all: AgentAccess[] = [];
  return {
    all,
    async findById(id) {
      return all.find(access => access._id.value === id) ?? null;
    },
    async findByPair(accountId, clientId) {
      return all.find(access => access.accountId.value === accountId && access.clientId === clientId) ?? null;
    },
    async save(access) {
      if (!all.includes(access)) all.push(access);
      return Result.ok();
    },
  };
}

const as = (subjectId?: string) =>
  new ExecutionContext({
    traceId: 'trace',
    auth: subjectId ? { subjectId, role: 'USER' } : {},
    eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }),
  });

const call = (scopes: string[]) =>
  UseAgentAccessCommandEvent.set({ clientId: 'assistant-1', clientName: null, scopes });

describe('UseAgentAccessCommandHandler and RevokeAgentAccessCommandHandler', () => {
  it('grants the access on the first call of the pair, notes the later ones, and answers the same id', async () => {
    const ana = Id.generate().value;
    const accesses = accessesInMemory();
    const handler = new UseAgentAccessCommandHandler(accesses, at);

    const first = await handler.execute(call(['openid', 'booking:read']), as(ana));
    expect(first.isSuccess()).toBe(true);
    expect(accesses.all).toHaveLength(1);
    expect(accesses.all[0].scopes).toEqual(['booking:read']);

    const second = await handler.execute(call(['booking:write']), as(ana));
    expect(second.isSuccess()).toBe(true);
    expect((second.data as UsedAgentAccess).id).toBe((first.data as UsedAgentAccess).id);
    expect(accesses.all).toHaveLength(1);
    expect(accesses.all[0].scopes).toEqual(['booking:read', 'booking:write']);
  });

  it('needs a signed-in caller', async () => {
    const refused = await new UseAgentAccessCommandHandler(accessesInMemory(), at).execute(call([]), as());
    expect(refused.isFailure() && refused.error.type).toBe('NotAllowed');
  });

  it('is revoked by its account, once, and refuses the pair’s next call by name; a stranger may not revoke it', async () => {
    const ana = Id.generate().value;
    const accesses = accessesInMemory();
    const use = new UseAgentAccessCommandHandler(accesses, at);
    const revoke = new RevokeAgentAccessCommandHandler(accesses, at);
    const { id } = (await use.execute(call(['booking:read']), as(ana))).data as UsedAgentAccess;

    const stranger = await revoke.execute(RevokeAgentAccessCommandEvent.set({ accessId: id }), as(Id.generate().value));
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourAgentAccess');

    expect((await revoke.execute(RevokeAgentAccessCommandEvent.set({ accessId: id }), as(ana))).isSuccess()).toBe(true);
    const again = await revoke.execute(RevokeAgentAccessCommandEvent.set({ accessId: id }), as(ana));
    expect(again.isFailure() && again.error.type).toBe('AgentAccessAlreadyRevoked');

    const refused = await use.execute(call(['booking:read']), as(ana));
    expect(refused.isFailure() && refused.error.type).toBe('AccessRevoked');

    const unknown = await revoke.execute(RevokeAgentAccessCommandEvent.set({ accessId: 'nope' }), as(ana));
    expect(unknown.isFailure() && unknown.error.type).toBe('NotFound');
  });
});
