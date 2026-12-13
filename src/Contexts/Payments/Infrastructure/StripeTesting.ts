import { Fetch } from '@Contexts/Payments/Infrastructure/StripeApi';

/** A request the fake Stripe received: its method, its path, and its parameters as Stripe would read them. */
export interface SentRequest {
  method: string;
  path: string;
  params: URLSearchParams;
  idempotencyKey: string | undefined;
  version: string | undefined;
}

/** An answer the fake gives as Stripe refusing the request: a 400 with Stripe's message. */
export class StripeRefusal {
  constructor(readonly message: string) {}
}

/**
 * A stand-in for Stripe's API in the specs: each answer is given for `METHOD /path`, and every request is kept to be read back.
 * A request nobody prepared an answer for is a 404, as Stripe answers an unknown object. With `idempotency`, a key sent again is
 * answered as Stripe does: the first answer under it, replayed, with `Idempotent-Replayed: true`, whatever the answers say now; sent
 * with other parameters than the first time, an `idempotency_error`.
 */
export function fakeStripe(
  answers: Record<string, unknown | ((request: SentRequest) => unknown)>,
  { idempotency = false }: { idempotency?: boolean } = {},
): {
  fetcher: Fetch;
  sent: SentRequest[];
} {
  const sent: SentRequest[] = [];
  const kept = new Map<string, { status: number; body: string; params: string }>();
  const fetcher: Fetch = async (url, init) => {
    const key = (init.headers as Record<string, string>)['idempotency-key'];
    const params = String(init.body ?? '');
    const first = idempotency && key ? kept.get(key) : undefined;
    const replay =
      first && first.params !== params
        ? {
            status: 400,
            body: JSON.stringify({ error: { type: 'idempotency_error', message: `Keys … other than '${key}'` } }),
            replayed: false,
          }
        : first && { ...first, replayed: true };
    const response = respond(url, init, replay);
    if (idempotency && key && !first) {
      kept.set(key, { status: response.status, body: await response.clone().text(), params });
    }
    return response;
  };
  const respond = (
    url: string,
    init: RequestInit,
    replay?: { status: number; body: string; replayed: boolean },
  ): Response => {
    const parsed = new URL(url);
    const method = init.method ?? 'GET';
    const params = new URLSearchParams(method === 'GET' ? parsed.search : String(init.body ?? ''));
    const headers = init.headers as Record<string, string>;
    const request = {
      method,
      path: parsed.pathname,
      params,
      idempotencyKey: headers['idempotency-key'],
      version: headers['stripe-version'],
    };
    sent.push(request);
    if (replay) {
      const headers: Record<string, string> = replay.replayed ? { 'idempotent-replayed': 'true' } : {};
      return new Response(replay.body, { status: replay.status, headers });
    }
    const answer = answers[`${method} ${parsed.pathname}`];
    if (answer === undefined) {
      return new Response(JSON.stringify({ error: { message: 'No such object' } }), { status: 404 });
    }
    const body = typeof answer === 'function' ? (answer as (r: SentRequest) => unknown)(request) : answer;
    if (body instanceof StripeRefusal) {
      return new Response(JSON.stringify({ error: { message: body.message } }), { status: 400 });
    }
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { fetcher, sent };
}
