import { EventEmitter } from 'events';
import { FastifyInstance } from 'fastify';

import { Role } from '@SharedKernel/Domain';
import { CommandEvent, IResult, NotAllowedException, NotFoundException, Result } from '@Architecture/Domain';
import { CommandHandler, ExecutionContext, Logger, Module } from '@Architecture/Application';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';

class Greet extends CommandEvent<{ name: string }> {}
class SignIn extends CommandEvent<{ name: string }> {}

/** Needs a caller, as every command does by default; refuses a name it does not know, and an impolite one. */
class GreetHandler extends CommandHandler<Greet> {
  greeted: string[] = [];
  async execute({ payload }: Greet, { auth }: ExecutionContext): Promise<IResult<unknown>> {
    if (payload.name === 'nobody') return Result.fail(new NotFoundException('Test', 'Nobody to greet'));
    if (payload.name === 'rude') return Result.fail(new NotAllowedException('Test', 'Not that one'));
    this.greeted.push(`${auth.subjectId}:${payload.name}`);
    return Result.ok(`greeting-${payload.name}`);
  }
}

/** Anyone may reach it: the handler says so once. */
class SignInHandler extends CommandHandler<SignIn> {
  static readonly anonymous = true;
  signedIn: string[] = [];
  async execute({ payload }: SignIn): Promise<IResult<unknown>> {
    this.signedIn.push(payload.name);
    return Result.ok();
  }
}

/** Who reaches a command is said once, on its handler, and the transport refuses at once (docs/adr/0053). */
describe('the transport asks for a command on a route', () => {
  const greet = new GreetHandler();
  const signIn = new SignInHandler();
  let app: FastifyApplication;
  let api: string;

  beforeAll(async () => {
    const quiet = () => undefined;
    const logger: Logger = { info: quiet, warn: quiet, error: quiet, debug: quiet };
    app = new FastifyApplication({
      logger,
      apiPrefix: 'v1',
      // A bearer token is the caller's id, for the test.
      authenticate: async request => {
        const token = request.headers.authorization?.replace('Bearer ', '');
        if (token) request.auth = { subjectId: token, role: Role.GUEST };
      },
    });
    app.setEventBus(new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }));
    app.registerModule(
      new Module({
        name: 'Greetings',
        commands: [
          { event: Greet, handlers: [greet] },
          { event: SignIn, handlers: [signIn] },
        ],
      }),
    );
    app.registerRoutes(
      '/',
      (fastify: FastifyInstance, _: unknown, done: () => void) => {
        fastify.post<{ Body: { name: string } }>('/later', (req, reply) => reply.acceptCommand(Greet.set(req.body)));
        fastify.post<{ Body: { name: string } }>('/now', (req, reply) =>
          reply.awaitCommand(Greet.set(req.body), { status: 201, present: id => ({ id }) }),
        );
        fastify.post<{ Body: { name: string } }>('/sign-in', (req, reply) => reply.acceptCommand(SignIn.set(req.body)));
        done();
      },
      {},
    );
    await app.startModules();
    await app.start(0);
    api = `${app.address}/v1`;
  });
  afterAll(() => app.stop());

  const post = (path: string, body: unknown, token?: string) =>
    fetch(`${api}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    });

  it('refuses a caller nobody signed in with 401, at once, and publishes nothing', async () => {
    const later = await post('/later', { name: 'Alice' });
    const now = await post('/now', { name: 'Alice' });

    expect(later.status).toBe(401);
    expect(now.status).toBe(401);
    expect(await later.json()).toEqual({ message: 'Authentication required' });
    expect(greet.greeted).toEqual([]);
  });

  it('accepts a command whose outcome is read later with 202 and its operation id', async () => {
    const response = await post('/later', { name: 'Bob' }, 'alice');

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ operationId: expect.any(String) });
  });

  it('lets anyone reach a command whose handler is marked anonymous', async () => {
    const response = await post('/sign-in', { name: 'Carol' });

    expect(response.status).toBe(202);
  });

  it('answers a command answered at once with its success', async () => {
    const response = await post('/now', { name: 'Dan' }, 'alice');

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ id: 'greeting-Dan' });
    expect(greet.greeted).toContain('alice:Dan');
  });

  it('refuses a command answered at once with a 4xx named by the rule that refused it', async () => {
    const missing = await post('/now', { name: 'nobody' }, 'alice');
    const forbidden = await post('/now', { name: 'rude' }, 'alice');

    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: 'NotFound', message: 'Nobody to greet' });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toEqual({ error: 'NotAllowed', message: 'Not that one' });
  });
});
