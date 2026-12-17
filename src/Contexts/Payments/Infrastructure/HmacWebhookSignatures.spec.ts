import { createHmac } from 'node:crypto';

import { HmacWebhookSignatures } from './HmacWebhookSignatures';

const SECRET = 'whsec_unit';
const body = '{"id":"evt_1","type":"account.updated","created":1,"data":{"id":"acct_1","status":"enabled"}}';
const now = new Date('2026-11-02T10:00:00Z');
const at = Math.floor(now.getTime() / 1000);

function header(payload: string, secret = SECRET, timestamp = at): string {
  const v1 = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  return `t=${timestamp},v1=${v1}`;
}

describe('HmacWebhookSignatures', () => {
  const signatures = new HmacWebhookSignatures(SECRET);

  it('accepts a body signed with the secret, sent now', () => {
    expect(signatures.verify(body, header(body), now)).toBe(true);
  });

  it('refuses a body the signature does not cover, a wrong secret, a missing or malformed header', () => {
    expect(signatures.verify(body.replace('enabled', 'disabled'), header(body), now)).toBe(false);
    expect(signatures.verify(body, header(body, 'whsec_other'), now)).toBe(false);
    expect(signatures.verify(body, undefined, now)).toBe(false);
    expect(signatures.verify(body, 'v1=abc', now)).toBe(false);
    expect(signatures.verify(body, `t=${at},v1=zz`, now)).toBe(false);
  });

  it('refuses a body more than five minutes old, and accepts one at the edge', () => {
    expect(signatures.verify(body, header(body, SECRET, at - 301), now)).toBe(false);
    expect(signatures.verify(body, header(body, SECRET, at - 300), now)).toBe(true);
  });

  it('refuses a body dated more than five minutes ahead, which would stay replayable until then, and accepts one at the edge', () => {
    expect(signatures.verify(body, header(body, SECRET, at + 301), now)).toBe(false);
    expect(signatures.verify(body, header(body, SECRET, at + 86_400), now)).toBe(false);
    expect(signatures.verify(body, header(body, SECRET, at + 300), now)).toBe(true);
  });

  it('accepts nothing when no secret is configured', () => {
    expect(new HmacWebhookSignatures(undefined).verify(body, header(body), now)).toBe(false);
  });
});
