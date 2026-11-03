import type { FastifyInstance } from 'fastify';
import { HttpError } from '../http';
import { Accounts, parseCredentials } from './accounts';
import { signedInAccount } from './authentication';
import type { TravellerDataExport } from './traveller-data';

export function registerAccountRoutes(
  server: FastifyInstance,
  accounts: Accounts,
  travellerData: TravellerDataExport,
): void {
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
    const account = await signedInAccount(accounts, request.headers.authorization, 'sign in to read your account');
    return reply.code(200).send(account);
  });

  // Registered as a sub-path of `me`, so it is never taken for anything else under `/accounts`.
  server.get('/accounts/me/export', async (request, reply) => {
    const account = await signedInAccount(accounts, request.headers.authorization, 'sign in to export your data');
    return reply.code(200).send(await travellerData.of(account));
  });

  // The account closes itself: only the account signed in may close it.
  server.post('/accounts/me/close', async (request, reply) => {
    const account = await signedInAccount(accounts, request.headers.authorization, 'sign in to close your account');
    await accounts.close(account);
    return reply.code(200).send({ id: account.id });
  });
}
