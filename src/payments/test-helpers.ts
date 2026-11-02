import { createHmac, randomUUID } from 'node:crypto';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export const PROVIDER_KEY = 'sk_test_provider';
export const SECRET = 'whsec_test_secret';
export const PASSWORD = 'correct horse battery';

export interface SentRequest {
  method: string | undefined;
  path: string | undefined;
  authorization: string | undefined;
  idempotencyKey: string | undefined;
  body: Record<string, unknown>;
}

/**
 * A stand-in payment provider, on a local port. It opens accounts and payments as the provider's API describes, and answers
 * a repeated `Idempotency-Key` with its first answer. `loseNextAnswer` opens one but fails the request, as a provider that
 * crashed after acting would; `failWith` fails every request with a status; `paymentStatus` is the status a payment is
 * answered with, which a test changes to answer something other than the provider's own. `refusedRefunds` is how many of the
 * next refund requests are refused with a `400`, before refunds are granted again; `refusedPayouts` does the same for payouts.
 */
export class StandInProvider {
  readonly sent: SentRequest[] = [];
  loseNextAnswer = false;
  refusedRefunds = 0;
  refusedPayouts = 0;
  failWith: number | undefined;
  paymentStatus = 'requires_payment';
  /** The transactions the provider lists for each day, as `YYYY-MM-DD`; a day not set lists none. */
  readonly transactionsByDate = new Map<string, unknown[]>();
  private readonly answers = new Map<string, { status: number; body: unknown }>();
  private accountsOpened = 0;
  private paymentsOpened = 0;
  private refundsOpened = 0;
  private payoutsOpened = 0;
  private readonly server: Server = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => (raw += chunk));
    request.on('end', () => {
      const body = raw === '' ? {} : (JSON.parse(raw) as Record<string, unknown>);
      const idempotencyKey = request.headers['idempotency-key'] as string | undefined;
      this.sent.push({
        method: request.method,
        path: request.url,
        authorization: request.headers.authorization as string | undefined,
        idempotencyKey,
        body,
      });
      if (this.failWith !== undefined) {
        response.writeHead(this.failWith).end();
        return;
      }
      if (request.method === 'GET' && request.url?.startsWith('/transactions')) {
        const date = new URL(request.url, 'http://provider.test').searchParams.get('date') ?? '';
        response
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify(this.transactionsByDate.get(date) ?? []));
        return;
      }
      if (request.url === '/refunds' && this.refusedRefunds > 0) {
        this.refusedRefunds--;
        response.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"amount exceeds what is left"}');
        return;
      }
      if (request.url === '/payouts' && this.refusedPayouts > 0) {
        this.refusedPayouts--;
        response.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"the account is not enabled"}');
        return;
      }
      let answer = idempotencyKey === undefined ? undefined : this.answers.get(idempotencyKey);
      if (answer === undefined) {
        answer =
          request.url === '/payments'
            ? this.payment(body)
            : request.url === '/refunds'
              ? this.refund(body)
              : request.url === '/payouts'
                ? this.payout(body)
                : this.account(body);
        if (idempotencyKey !== undefined) {
          this.answers.set(idempotencyKey, answer);
        }
      }
      if (this.loseNextAnswer) {
        this.loseNextAnswer = false;
        response.writeHead(500).end();
        return;
      }
      response.writeHead(answer.status, { 'content-type': 'application/json' }).end(JSON.stringify(answer.body));
    });
  });
  url = '';

  async listen(): Promise<void> {
    await new Promise<void>(resolve => this.server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>(resolve => this.server.close(() => resolve()));
  }

  /** The requests the provider was sent to open accounts. */
  opens(): SentRequest[] {
    return this.sent.filter(request => request.path === '/accounts');
  }

  /** The requests the provider was sent to open payments. */
  payments(): SentRequest[] {
    return this.sent.filter(request => request.path === '/payments');
  }

  /** The requests the provider was sent to refund payments. */
  refunds(): SentRequest[] {
    return this.sent.filter(request => request.path === '/refunds');
  }

  /** The requests the provider was sent to list the transactions of a day. */
  transactionRequests(): SentRequest[] {
    return this.sent.filter(request => request.method === 'GET' && request.path?.startsWith('/transactions'));
  }

  /** The requests the provider was sent to pay out accounts. */
  payouts(): SentRequest[] {
    return this.sent.filter(request => request.path === '/payouts');
  }

  private refund(body: Record<string, unknown>): { status: number; body: unknown } {
    const id = `re_${++this.refundsOpened}`;
    return {
      status: 201,
      body: { id, payment: body.payment, amount: body.amount, reference: body.reference, status: 'pending' },
    };
  }

  private payout(body: Record<string, unknown>): { status: number; body: unknown } {
    const id = `po_${++this.payoutsOpened}`;
    return {
      status: 201,
      body: { id, account: body.account, amount: body.amount, reference: body.reference, status: 'pending' },
    };
  }

  private account(body: Record<string, unknown>): { status: number; body: unknown } {
    const id = `acct_${++this.accountsOpened}`;
    return {
      status: 201,
      body: {
        id,
        reference: body.reference,
        status: 'pending',
        onboardingUrl: `https://provider.test/onboard/${id}?session=onboard-${id}`,
      },
    };
  }

  private payment(body: Record<string, unknown>): { status: number; body: unknown } {
    const id = `pay_${++this.paymentsOpened}`;
    return {
      status: 201,
      body: {
        id,
        amount: body.amount,
        reference: body.reference,
        status: this.paymentStatus,
        payUrl: `https://provider.test/pay/${id}?session=pay-${id}`,
      },
    };
  }
}

export const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A webhook event as the provider sends it: its type, its creation time in unix seconds, and its data. */
export function event(type: string, data: unknown, created: number = nowSeconds()): string {
  return JSON.stringify({ id: `evt_${randomUUID()}`, type, created, data });
}

/** The `Provider-Signature` header for `body`, signed with `secret` at time `at`. */
export function signature(
  body: string,
  { secret = SECRET, at = nowSeconds() }: { secret?: string; at?: number } = {},
): string {
  const hex = createHmac('sha256', secret).update(`${at}.${body}`).digest('hex');
  return `t=${at},v1=${hex}`;
}
