import { Fetch } from '@Contexts/Payments/Infrastructure/StripeApi';

/** A request the fake Stripe received: its method, its path, and its parameters as Stripe would read them. */
export interface SentRequest {
  method: string;
  path: string;
  params: URLSearchParams;
  idempotencyKey: string | undefined;
  version: string | undefined;
}

/**
 * A stand-in for Stripe's API in the specs: each answer is given for `METHOD /path`, and every request is kept to be read back.
 * A request nobody prepared an answer for is a 404, as Stripe answers an unknown object.
 */
export function fakeStripe(answers: Record<string, unknown | ((request: SentRequest) => unknown)>): {
  fetcher: Fetch;
  sent: SentRequest[];
} {
  const sent: SentRequest[] = [];
  const fetcher: Fetch = async (url, init) => {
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
    const answer = answers[`${method} ${parsed.pathname}`];
    if (answer === undefined) {
      return new Response(JSON.stringify({ error: { message: 'No such object' } }), { status: 404 });
    }
    const body = typeof answer === 'function' ? (answer as (r: SentRequest) => unknown)(request) : answer;
    return new Response(JSON.stringify(body), { status: 200 });
  };
  return { fetcher, sent };
}
