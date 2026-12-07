import { HmacTokens } from './HmacTokens';

/**
 * The account's token, and an acting session's (ADR 124): the account's token naming the administrator acting as it and the session,
 * signed over all four, so that neither the actor nor the session can be changed or dropped without the signature failing.
 */
const tokens = () => new HmacTokens(async () => 'a-key-only-the-application-holds');

describe('HmacTokens', () => {
  it('proves the account and its session epoch, and nothing more, for a token signing in issued', async () => {
    const token = await tokens().issue('account-1', 2);

    expect(await tokens().verify(token)).toEqual({ accountId: 'account-1', sessionEpoch: 2 });
  });

  it('proves the account, its epoch, the administrator acting as it and the session, for an acting session’s token', async () => {
    const token = await tokens().issueActing('account-1', 2, { administratorId: 'admin-1', sessionId: 'session-1' });

    expect(await tokens().verify(token)).toEqual({
      accountId: 'account-1',
      sessionEpoch: 2,
      acting: { administratorId: 'admin-1', sessionId: 'session-1' },
    });
  });

  it('proves nothing once the actor or the session is changed or dropped, or the signature is another key’s', async () => {
    const token = await tokens().issueActing('account-1', 2, { administratorId: 'admin-1', sessionId: 'session-1' });
    const signature = token.slice(token.lastIndexOf('.') + 1);

    expect(await tokens().verify(`account-1.2.admin-2.session-1.${signature}`)).toBeNull();
    expect(await tokens().verify(`account-1.2.${signature}`)).toBeNull();
    expect(await tokens().verify(`account-1.2.admin-1.${signature}`)).toBeNull();
    expect(await new HmacTokens(async () => 'another-key').verify(token)).toBeNull();
  });
});
