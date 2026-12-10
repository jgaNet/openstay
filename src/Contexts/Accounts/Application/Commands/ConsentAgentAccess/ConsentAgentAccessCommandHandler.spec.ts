import { EventEmitter } from 'events';

import { ExecutionContext } from '@Architecture/Application';
import { Id, Result } from '@Architecture/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';

import { AgentAccess } from '@Contexts/Accounts/Domain/AgentAccess/AgentAccess';
import { IAgentAccesses } from '@Contexts/Accounts/Application/Ports/IAgentAccesses';
import { RevokeAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/RevokeAgentAccess/RevokeAgentAccessCommandEvent';
import { RevokeAgentAccessCommandHandler } from '@Contexts/Accounts/Application/Commands/RevokeAgentAccess/RevokeAgentAccessCommandHandler';
import { UseAgentAccessCommandEvent } from '@Contexts/Accounts/Application/Commands/UseAgentAccess/UseAgentAccessCommandEvent';
import { UseAgentAccessCommandHandler } from '@Contexts/Accounts/Application/Commands/UseAgentAccess/UseAgentAccessCommandHandler';

import { ConsentAgentAccessCommandEvent } from './ConsentAgentAccessCommandEvent';
import { ConsentAgentAccessCommandHandler, ConsentedAgentAccess } from './ConsentAgentAccessCommandHandler';

/**
 * A consent through the handlers (ADR 138): it grants a new access, notes a standing one, and grants anew one the person
 * revoked, under the same id, which the agent's next call is then served by; a call alone never lifts the revocation.
 */
const at = () => new Date('2026-12-09T10:00:00Z');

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

const consentTo = (scopes: string[]) =>
  ConsentAgentAccessCommandEvent.set({ clientId: 'assistant-1', clientName: 'ChatGPT', scopes });
const call = (scopes: string[]) =>
  UseAgentAccessCommandEvent.set({ clientId: 'assistant-1', clientName: null, scopes });

describe('ConsentAgentAccessCommandHandler', () => {
  it('grants the access on a first consent and notes a later one under the same id', async () => {
    const ana = Id.generate().value;
    const accesses = accessesInMemory();
    const consent = new ConsentAgentAccessCommandHandler(accesses, at);

    const first = await consent.execute(consentTo(['openid', 'booking:read']), as(ana));
    expect(first.isSuccess()).toBe(true);
    const second = await consent.execute(consentTo(['booking:write']), as(ana));
    expect((second.data as ConsentedAgentAccess).id).toBe((first.data as ConsentedAgentAccess).id);
    expect(accesses.all).toHaveLength(1);
    expect(accesses.all[0].scopes).toEqual(['booking:read', 'booking:write']);
  });

  it('needs a signed-in caller', async () => {
    const refused = await new ConsentAgentAccessCommandHandler(accessesInMemory(), at).execute(consentTo([]), as());
    expect(refused.isFailure() && refused.error.type).toBe('NotAllowed');
  });

  it('grants anew an access the person revoked, which a call alone never does', async () => {
    const ana = Id.generate().value;
    const accesses = accessesInMemory();
    const consent = new ConsentAgentAccessCommandHandler(accesses, at);
    const use = new UseAgentAccessCommandHandler(accesses, at);
    const revoke = new RevokeAgentAccessCommandHandler(accesses, at);

    const { id } = (await consent.execute(consentTo(['booking:write']), as(ana))).data as ConsentedAgentAccess;
    expect((await revoke.execute(RevokeAgentAccessCommandEvent.set({ accessId: id }), as(ana))).isSuccess()).toBe(true);
    const refused = await use.execute(call(['booking:read']), as(ana));
    expect(refused.isFailure() && refused.error.type).toBe('AccessRevoked');

    const again = await consent.execute(consentTo(['booking:read']), as(ana));
    expect(again.isSuccess()).toBe(true);
    expect((again.data as ConsentedAgentAccess).id).toBe(id);
    expect(accesses.all[0].stands).toBe(true);
    expect(accesses.all[0].scopes).toEqual(['booking:read']);
    expect((await use.execute(call(['booking:read']), as(ana))).isSuccess()).toBe(true);
  });
});
