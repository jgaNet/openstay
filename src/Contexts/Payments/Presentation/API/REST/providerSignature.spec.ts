import { createHmac } from 'node:crypto';

import { isFromProvider } from '@Contexts/Payments/Presentation/API/REST/providerSignature';

const sign = (t: number, body: string, secret = 'whsec') =>
  `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;

describe('isFromProvider', () => {
  const now = new Date('2030-01-01T00:00:00Z');
  const t = now.getTime() / 1000;

  beforeEach(() => {
    process.env.PAYMENT_WEBHOOK_SECRET = 'whsec';
  });
  afterEach(() => {
    delete process.env.PAYMENT_WEBHOOK_SECRET;
  });

  it('accepts the signature of the body as sent, within five minutes', () => {
    expect(isFromProvider('{"a":1}', sign(t, '{"a":1}'), now)).toBe(true);
    expect(isFromProvider('{"a":1}', sign(t - 300, '{"a":1}'), now)).toBe(true);
  });

  it('refuses another body, another secret, no header, a stale time and no secret', () => {
    expect(isFromProvider('{"a":2}', sign(t, '{"a":1}'), now)).toBe(false);
    expect(isFromProvider('{"a":1}', sign(t, '{"a":1}', 'other'), now)).toBe(false);
    expect(isFromProvider('{"a":1}', undefined, now)).toBe(false);
    expect(isFromProvider('{"a":1}', 'garbage', now)).toBe(false);
    expect(isFromProvider('{"a":1}', sign(t - 301, '{"a":1}'), now)).toBe(false);
    delete process.env.PAYMENT_WEBHOOK_SECRET;
    expect(isFromProvider('{"a":1}', sign(t, '{"a":1}'), now)).toBe(false);
  });
});
