import { HmacTokens, TOKEN_LIFETIME_SECONDS, tokenKeyOf } from './HmacTokens';

/**
 * The account's token, and an acting session's (ADR 125): the account's token naming the administrator acting as it and the session,
 * signed over all of it, so that neither the actor nor the session can be changed or dropped without the signature failing. Each
 * carries the second it was issued at, and is refused thirty days after (ADR 155).
 */
const ISSUED = new Date('2026-12-01T10:00:00.000Z');
let now = ISSUED;
const tokens = (key = 'a-key-only-the-application-holds') =>
  new HmacTokens(
    async () => key,
    () => now,
  );

beforeEach(() => {
  now = ISSUED;
});

describe('HmacTokens', () => {
  it('proves the account and its session epoch, and nothing more, for a token signing in issued', async () => {
    const token = await tokens().issue('account-1', 2);

    expect(token.split('.')).toHaveLength(4);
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
    const issuedAt = token.split('.')[2];
    const signature = token.slice(token.lastIndexOf('.') + 1);

    expect(await tokens().verify(`account-1.2.${issuedAt}.admin-2.session-1.${signature}`)).toBeNull();
    expect(await tokens().verify(`account-1.2.${issuedAt}.${signature}`)).toBeNull();
    expect(await tokens().verify(`account-1.2.${issuedAt}.admin-1.${signature}`)).toBeNull();
    expect(await tokens('another-key').verify(token)).toBeNull();
  });

  it('proves nothing once the issue time is changed, or thirty days after it was issued', async () => {
    const token = await tokens().issue('account-1', 2);
    const [id, epoch, issuedAt, signature] = token.split('.');

    expect(await tokens().verify(`${id}.${epoch}.${Number(issuedAt) + 86_400}.${signature}`)).toBeNull();
    now = new Date(ISSUED.getTime() + (TOKEN_LIFETIME_SECONDS - 1) * 1000);
    expect(await tokens().verify(token)).toEqual({ accountId: 'account-1', sessionEpoch: 2 });
    now = new Date(ISSUED.getTime() + TOKEN_LIFETIME_SECONDS * 1000);
    expect(await tokens().verify(token)).toBeNull();
  });

  it('refuses a token issued before the issue time was signed into it: its holder signs in again', async () => {
    const { createHmac } = await import('node:crypto');
    const sign = (body: string) =>
      createHmac('sha256', 'a-key-only-the-application-holds').update(body).digest('base64url');

    expect(await tokens().verify(`account-1.2.${sign('account-1.2')}`)).toBeNull();
    expect(await tokens().verify(`account-1.2.admin-1.session-1.${sign('account-1.2.admin-1.session-1')}`)).toBeNull();
  });
});

describe('ACCOUNT_TOKEN_KEY (ADR 155)', () => {
  it('is 32 bytes or more, in hexadecimal; anything else stops the application', () => {
    const key = 'ab'.repeat(32);
    expect(tokenKeyOf(` ${key}\n`)).toBe(key);
    expect(() => tokenKeyOf('ab'.repeat(31))).toThrow(/ACCOUNT_TOKEN_KEY/);
    expect(() => tokenKeyOf('zz'.repeat(32))).toThrow(/ACCOUNT_TOKEN_KEY/);
    expect(() => tokenKeyOf('a'.repeat(65))).toThrow(/ACCOUNT_TOKEN_KEY/);
  });
});
