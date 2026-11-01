import { FastifyInstance } from 'fastify';
import { requireAccountId } from '../auth';
import { Database } from '../database';
import { bodyOf, stringArrayField, stringField } from '../http';
import { findAccount, signIn, signUp } from './accounts';

export function accountRoutes(db: Database) {
  return async (app: FastifyInstance) => {
    app.post('/accounts', async (request, reply) => {
      const body = bodyOf(request);
      const id = await signUp(db, {
        email: stringField(body, 'email'),
        password: stringField(body, 'password'),
        roles: stringArrayField(body, 'roles'),
      });
      return reply.status(201).send({ id });
    });

    app.post('/accounts/login', async request => {
      const body = bodyOf(request);
      const token = await signIn(db, { email: stringField(body, 'email'), password: stringField(body, 'password') });
      return { token };
    });

    app.get('/accounts/me', async request => findAccount(db, requireAccountId(db, request)));
  };
}
