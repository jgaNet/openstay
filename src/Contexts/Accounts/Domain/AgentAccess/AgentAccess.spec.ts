import { Id } from '@Architecture/Domain';

import { AgentAccess } from './AgentAccess';
import { AgentAccessGrantedEvent, AgentAccessRevokedEvent, AgentScopesWidenedEvent } from './AgentAccessEvents';

const at = new Date('2026-11-29T10:00:00Z');
const later = new Date('2026-11-29T11:00:00Z');
const call = { clientId: 'assistant-1', clientName: null, scopes: ['openid', 'booking:read', 'profile:read'] };

describe('AgentAccess', () => {
  it('is granted on the first call of the pair, keeping the delegation scopes alone, and records it', () => {
    const accountId = Id.generate();
    const granted = AgentAccess.open({ accountId, call, at });

    expect(granted.isSuccess()).toBe(true);
    const access = granted.data!;
    expect(access.accountId.equals(accountId)).toBe(true);
    expect(access.clientId).toBe('assistant-1');
    expect(access.scopes).toEqual(['booking:read', 'profile:read']);
    expect(access.stands).toBe(true);
    expect(access.toSnapshot()).toMatchObject({
      clientName: null,
      grantedAt: at.toISOString(),
      lastUsedAt: at.toISOString(),
    });
    expect(access.pullDomainEvents()).toEqual([
      AgentAccessGrantedEvent.set({
        accessId: access._id.value,
        accountId: accountId.value,
        clientId: 'assistant-1',
        scopes: ['booking:read', 'profile:read'],
      }),
    ]);
  });

  it('notes a later call, takes the name the call brings, and widens the scopes once, recording it', () => {
    const access = AgentAccess.open({ accountId: Id.generate(), call, at }).data!;
    access.pullDomainEvents();

    expect(access.noteCall({ call: { ...call, clientName: 'Claude' }, at: later }).isSuccess()).toBe(true);
    expect(access.toSnapshot()).toMatchObject({ clientName: 'Claude', lastUsedAt: later.toISOString() });
    expect(access.pullDomainEvents()).toEqual([]);

    const wider = { ...call, scopes: ['booking:write', 'booking:read'] };
    expect(access.noteCall({ call: wider, at: later }).isSuccess()).toBe(true);
    expect(access.scopes).toEqual(['booking:read', 'booking:write', 'profile:read']);
    expect(access.pullDomainEvents()).toEqual([
      AgentScopesWidenedEvent.set({
        accessId: access._id.value,
        accountId: access.accountId.value,
        clientId: 'assistant-1',
        scopes: ['booking:read', 'booking:write', 'profile:read'],
      }),
    ]);
  });

  it('is revoked by its account once, records who and when, and refuses every call from then on', () => {
    const accountId = Id.generate();
    const access = AgentAccess.open({ accountId, call, at }).data!;
    access.pullDomainEvents();

    const stranger = access.revoke({ by: Id.generate(), at: later });
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourAgentAccess');

    expect(access.revoke({ by: accountId, at: later }).isSuccess()).toBe(true);
    expect(access.stands).toBe(false);
    expect(access.pullDomainEvents()).toEqual([
      AgentAccessRevokedEvent.set({
        accessId: access._id.value,
        accountId: accountId.value,
        clientId: 'assistant-1',
        by: accountId.value,
        at: later.toISOString(),
      }),
    ]);

    const again = access.revoke({ by: accountId, at: later });
    expect(again.isFailure() && again.error.type).toBe('AgentAccessAlreadyRevoked');
    const used = access.noteCall({ call, at: later });
    expect(used.isFailure() && used.error.type).toBe('AccessRevoked');
  });

  it('takes a consent to a standing access as a call, recording nothing but a widening', () => {
    const access = AgentAccess.open({ accountId: Id.generate(), call, at }).data!;
    access.pullDomainEvents();

    expect(access.consent({ call, at: later }).isSuccess()).toBe(true);
    expect(access.toSnapshot()).toMatchObject({ grantedAt: at.toISOString(), lastUsedAt: later.toISOString() });
    expect(access.pullDomainEvents()).toEqual([]);
  });

  it('is granted anew when the person consents after revoking it, with only the scopes of that consent', () => {
    const accountId = Id.generate();
    const access = AgentAccess.open({
      accountId,
      call: { ...call, scopes: ['booking:write', 'profile:read'] },
      at,
    }).data!;
    access.revoke({ by: accountId, at });
    access.pullDomainEvents();

    const consented = access.consent({ call: { ...call, clientName: 'ChatGPT', scopes: ['booking:read'] }, at: later });
    expect(consented.isSuccess()).toBe(true);
    expect(access.stands).toBe(true);
    expect(access.scopes).toEqual(['booking:read']);
    expect(access.toSnapshot()).toMatchObject({
      clientName: 'ChatGPT',
      grantedAt: later.toISOString(),
      lastUsedAt: later.toISOString(),
      revokedAt: null,
    });
    expect(access.pullDomainEvents()).toEqual([
      AgentAccessGrantedEvent.set({
        accessId: access._id.value,
        accountId: accountId.value,
        clientId: 'assistant-1',
        scopes: ['booking:read'],
      }),
    ]);
    expect(access.noteCall({ call, at: later }).isSuccess()).toBe(true);
  });

  it('is rebuilt from storage without recording anything, and throws on a time it cannot read', () => {
    const snapshot = {
      id: Id.generate().value,
      accountId: Id.generate().value,
      clientId: 'assistant-1',
      clientName: 'Claude',
      scopes: ['booking:read'],
      grantedAt: at.toISOString(),
      lastUsedAt: later.toISOString(),
      revokedAt: null,
      version: 3,
    };
    const stored = AgentAccess.fromSnapshot(snapshot);
    expect(stored.toSnapshot()).toEqual(snapshot);
    expect(stored.version).toBe(3);
    expect(stored.pullDomainEvents()).toEqual([]);

    expect(() => AgentAccess.fromSnapshot({ ...snapshot, lastUsedAt: 'yesterday' })).toThrow(/lastUsedAt/);
  });
});
