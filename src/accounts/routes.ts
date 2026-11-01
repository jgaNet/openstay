import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http';
import { Accounts, parseCredentials } from './accounts';

/** The token in an `Authorization: Bearer <token>` header, if there is one. */
function bearerToken(header: string | undefined): string | undefined {
  return /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];
}

export function registerAccountRoutes(server: FastifyInstance, accounts: Accounts): void {
  server.post('/accounts', async (request, reply) => {
    const id = await accounts.create(request.body);
    return reply.code(201).send({ id });
  });

  server.post('/accounts/login', async (request, reply) => {
    const credentials = parseCredentials(request.body);
    const token = await accounts.signIn(credentials);
    if (token === undefined) {
      // The same answer whether the email has an account or not.
      throw new HttpError(401, 'email or password is wrong');
    }
    return reply.code(200).send({ token });
  });

  server.get('/accounts/me', async (request, reply) => {
    const token = bearerToken(request.headers.authorization);
    const account = token === undefined ? undefined : accounts.findByToken(token);
    if (account === undefined) {
      throw new HttpError(401, 'sign in to read your account');
    }
    return reply.code(200).send(account);
  });
}
