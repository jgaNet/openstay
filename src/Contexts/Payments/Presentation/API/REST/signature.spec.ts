import { createHmac } from 'node:crypto';

import { isSignedByProvider } from '@Contexts/Payments/Presentation/API/REST/signature';

const body = '{"id":"evt_1"}';
const sign = (t: number, secret = 'whsec', payload = body) =>
  createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex');

describe('isSignedByProvider', () => {
  const now = 1_000_000;

  it('accepts a body signed with the secret, a moment ago', () => {
    const header = `t=${now - 10},v1=${sign(now - 10)}`;
    expect(isSignedByProvider({ header, body, secret: 'whsec', nowSeconds: now })).toBe(true);
  });

  it.each([
    ['no header', undefined],
    ['no signature', `t=${now}`],
    ['another secret', `t=${now},v1=${sign(now, 'other')}`],
    ['another body', `t=${now},v1=${sign(now, 'whsec', '{}')}`],
    ['a malformed signature', `t=${now},v1=zz`],
    ['more than five minutes ago', `t=${now - 301},v1=${sign(now - 301)}`],
  ])('refuses %s', (_, header) => {
    expect(isSignedByProvider({ header, body, secret: 'whsec', nowSeconds: now })).toBe(false);
  });

  it('refuses everything when no secret is configured', () => {
    const header = `t=${now},v1=${sign(now, '')}`;
    expect(isSignedByProvider({ header, body, secret: undefined, nowSeconds: now })).toBe(false);
  });
});
