import { FastifyInstance } from 'fastify';

/** Where the orchestrator asks whether the process is alive, and whether it takes requests (ADR 200). */
export const LIVE_PATH = '/health/live';
export const READY_PATH = '/health/ready';

/** How long the readiness check waits for the database before it answers that the process is not ready. */
const READY_TIMEOUT_MS = 2000;

export interface Health {
  /** Whether the process stops: from the signal on, it takes no new request, so that the orchestrator sends them elsewhere. */
  readonly stopping: boolean;
  /** Asks the database one statement on the connection the requests use: resolves when it answers. */
  reachDatabase(): Promise<unknown>;
}

/**
 * The probes (ADR 200), outside the API's grammar and its limits, answered to anyone, with nothing of the state in them:
 * - `/health/live` answers 200 while the process answers at all: a database that cannot be reached does not make the orchestrator
 *   restart a process that would find it just as unreachable;
 * - `/health/ready` answers 200 when the database answers within two seconds and the process is not stopping, 503 otherwise, with
 *   the reason (`stopping`, `database`).
 */
export function serveHealth(fastify: FastifyInstance, health: Health): void {
  fastify.get(LIVE_PATH, async (_, reply) => reply.code(200).send({ status: 'ok' }));
  fastify.get(READY_PATH, async (_, reply) => {
    if (health.stopping) return reply.code(503).send({ status: 'unavailable', reason: 'stopping' });
    const reached = await within(health.reachDatabase(), READY_TIMEOUT_MS);
    return reached
      ? reply.code(200).send({ status: 'ok' })
      : reply.code(503).send({ status: 'unavailable', reason: 'database' });
  });
}

/** Whether `work` resolves within `ms`: a rejection or a late answer is false. */
async function within(work: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<boolean>(resolve => (timer = setTimeout(() => resolve(false), ms)));
  try {
    return await Promise.race([
      work.then(
        () => true,
        () => false,
      ),
      late,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
