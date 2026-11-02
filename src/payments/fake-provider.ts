import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

/**
 * What the next `POST /accounts` does: answers, fails before opening anything, opens the account and then fails, or answers
 * something that is not an account.
 */
export type ProviderMode = 'ok' | 'down' | 'opened-then-down' | 'malformed';

/** One request the provider received: its method, path, headers and parsed body. */
export interface ReceivedRequest {
  method: string;
  path: string;
  headers: IncomingMessage['headers'];
  body: unknown;
}

/** An account the fake provider holds. */
export interface FakeAccount {
  id: string;
  reference: string;
  status: string;
  onboardingUrl: string;
}

/**
 * The payment provider on this machine, for tests. It answers the account routes of the provider's API for one key, honours
 * `Idempotency-Key` as the provider does (the same key again gets the first answer), and records every request it receives.
 */
export interface FakeProvider {
  readonly url: string;
  readonly requests: ReceivedRequest[];
  readonly accounts: Map<string, FakeAccount>;
  mode: ProviderMode;
  setStatus(id: string, status: string): void;
  close(): Promise<void>;
}

export async function startFakeProvider(key: string): Promise<FakeProvider> {
  const requests: ReceivedRequest[] = [];
  const accounts = new Map<string, FakeAccount>();
  const answers = new Map<string, { code: number; body: unknown }>();
  let opened = 0;
  const provider: { mode: ProviderMode } = { mode: 'ok' };

  const server: Server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', chunk => (text += chunk));
    request.on('end', () => {
      const path = request.url ?? '';
      requests.push({
        method: request.method ?? '',
        path,
        headers: request.headers,
        body: text === '' ? undefined : JSON.parse(text),
      });
      answer(request, response, text);
    });
  });

  function answer(request: IncomingMessage, response: ServerResponse, text: string) {
    const send = (code: number, body: unknown) => {
      response.writeHead(code, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (request.headers.authorization !== `Bearer ${key}`) {
      return send(401, { message: 'the key is wrong' });
    }
    const idempotencyKey = request.headers['idempotency-key'];
    if (request.method === 'POST' && request.url === '/accounts') {
      if (typeof idempotencyKey === 'string' && answers.has(idempotencyKey)) {
        const first = answers.get(idempotencyKey)!;
        return send(first.code, first.body);
      }
      if (provider.mode === 'down') {
        return send(500, { message: 'unavailable' });
      }
      if (provider.mode === 'malformed') {
        return send(201, { id: 'acct_malformed' });
      }
      opened += 1;
      const id = `acct_${opened}`;
      const reference = (JSON.parse(text) as { reference: string }).reference;
      const account: FakeAccount = {
        id,
        reference,
        status: 'pending',
        onboardingUrl: `https://onboarding.example.test/${id}`,
      };
      accounts.set(id, account);
      const answered = { code: 201, body: account };
      if (typeof idempotencyKey === 'string') {
        answers.set(idempotencyKey, answered);
      }
      if (provider.mode === 'opened-then-down') {
        return send(500, { message: 'unavailable' });
      }
      return send(answered.code, answered.body);
    }
    const match = /^\/accounts\/([^/]+)$/.exec(request.url ?? '');
    if (request.method === 'GET' && match) {
      const account = accounts.get(match[1]);
      return account === undefined ? send(404, { message: 'no such account' }) : send(200, account);
    }
    return send(404, { message: 'no such route' });
  }

  await new Promise<void>(resolveListening => server.listen(0, '127.0.0.1', resolveListening));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    accounts,
    get mode() {
      return provider.mode;
    },
    set mode(value: ProviderMode) {
      provider.mode = value;
    },
    setStatus(id: string, status: string) {
      const account = accounts.get(id);
      if (account === undefined) throw new Error(`no account ${id}`);
      account.status = status;
    },
    close: () =>
      new Promise<void>(resolveClosed => {
        server.closeAllConnections();
        server.close(() => resolveClosed());
      }),
  };
}
