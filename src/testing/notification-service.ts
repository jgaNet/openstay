import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

/** A notice the fake service received: its body as sent, when it arrived, and how it answered. */
export interface Arrival {
  at: number;
  body: Record<string, string>;
  answered: 'accepted' | 'refused' | 'silent';
}

/** A notification service on this machine, and what it has received. */
export interface Service {
  url: string;
  arrivals: Arrival[];
  close(): Promise<void>;
}

/**
 * A notification service on this machine. Each notice it receives is answered as `answer` says, given how many notices it
 * has received before and the notice's body: `accept` (204), `refuse` (500), or `silent` (never answered).
 */
export async function serviceAnswering(
  answer: (received: number, body: Record<string, string>) => 'accept' | 'refuse' | 'silent',
): Promise<Service> {
  const arrivals: Arrival[] = [];
  const server: Server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', chunk => (text += chunk));
    request.on('end', () => {
      const body = JSON.parse(text) as Record<string, string>;
      const outcome = answer(arrivals.length, body);
      const answered = outcome === 'accept' ? 'accepted' : outcome === 'refuse' ? 'refused' : 'silent';
      arrivals.push({ at: Date.now(), body, answered });
      if (outcome === 'silent') {
        return;
      }
      response.statusCode = outcome === 'accept' ? 204 : 500;
      response.end();
    });
  });
  await new Promise<void>(resolveListening => server.listen(0, '127.0.0.1', resolveListening));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/notify`,
    arrivals,
    close: () =>
      new Promise<void>(resolveClosed => {
        server.closeAllConnections();
        server.close(() => resolveClosed());
      }),
  };
}
