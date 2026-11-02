import { createHmac } from 'node:crypto';
import { verifyWebhookSignature, WEBHOOK_TOLERANCE_SECONDS } from './webhook-signature';

const SECRET = 'whsec_test';
const BODY = '{"id":"evt_1","type":"account.updated"}';
const NOW_MS = Date.UTC(2026, 10, 2, 12, 0, 0);
const NOW_S = NOW_MS / 1000;

const sign = (body: string, timestamp: number, secret = SECRET): string =>
  createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');

describe('the webhook signature', () => {
  it('accepts the signature of the body, made now', () => {
    expect(verifyWebhookSignature(`t=${NOW_S},v1=${sign(BODY, NOW_S)}`, BODY, SECRET, NOW_MS)).toBe(true);
  });

  it('accepts a header with several signatures when one of them matches', () => {
    const header = `t=${NOW_S},v1=${'0'.repeat(64)},v1=${sign(BODY, NOW_S)}`;
    expect(verifyWebhookSignature(header, BODY, SECRET, NOW_MS)).toBe(true);
  });

  it('refuses a signature made under another secret, or of another body, ', () => {
    expect(verifyWebhookSignature(`t=${NOW_S},v1=${sign(BODY, NOW_S, 'other')}`, BODY, SECRET, NOW_MS)).toBe(false);
    expect(verifyWebhookSignature(`t=${NOW_S},v1=${sign('{}', NOW_S)}`, BODY, SECRET, NOW_MS)).toBe(false);
  });

  it('refuses a header without a timestamp, without a signature, or with a signature of the wrong length', () => {
    expect(verifyWebhookSignature(`v1=${sign(BODY, NOW_S)}`, BODY, SECRET, NOW_MS)).toBe(false);
    expect(verifyWebhookSignature(`t=${NOW_S}`, BODY, SECRET, NOW_MS)).toBe(false);
    expect(verifyWebhookSignature(`t=${NOW_S},v1=abcd`, BODY, SECRET, NOW_MS)).toBe(false);
    expect(verifyWebhookSignature(`t=soon,v1=${sign(BODY, NOW_S)}`, BODY, SECRET, NOW_MS)).toBe(false);
  });

  it('refuses everything when there is no header, or no secret', () => {
    expect(verifyWebhookSignature(undefined, BODY, SECRET, NOW_MS)).toBe(false);
    expect(verifyWebhookSignature(`t=${NOW_S},v1=${sign(BODY, NOW_S)}`, BODY, undefined, NOW_MS)).toBe(false);
    expect(verifyWebhookSignature(`t=${NOW_S},v1=${sign(BODY, NOW_S, '')}`, BODY, '', NOW_MS)).toBe(false);
  });

  it('accepts a signature exactly at the tolerance, and refuses one a second past it', () => {
    const atLimit = NOW_S - WEBHOOK_TOLERANCE_SECONDS;
    expect(verifyWebhookSignature(`t=${atLimit},v1=${sign(BODY, atLimit)}`, BODY, SECRET, NOW_MS)).toBe(true);
    const past = atLimit - 1;
    expect(verifyWebhookSignature(`t=${past},v1=${sign(BODY, past)}`, BODY, SECRET, NOW_MS)).toBe(false);
  });
});
