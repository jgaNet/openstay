import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyAccountController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyAccountController';
import {
  CloseAccountResSchema,
  ExportMyDataResSchema,
  GetMyAccountResSchema,
  SignInBodySchema,
  SignInResSchema,
  SignUpBodySchema,
  SignUpResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/accounts.routes.schema';

/** Mounted from the root, with full paths, as Listings' and Booking's are (ADR 16, ADR 26). */
export const accountRoutes = function (
  fastify: FastifyInstance,
  { accountsModule }: { accountsModule: Module },
  done: () => void,
) {
  const controller = new FastifyAccountController({ module: accountsModule });

  fastify.post(
    '/accounts',
    { schema: { tags: ['accounts'], body: SignUpBodySchema, response: SignUpResSchema } },
    controller.signUp.bind(controller),
  );

  fastify.post(
    '/accounts/login',
    { schema: { tags: ['accounts'], body: SignInBodySchema, response: SignInResSchema } },
    controller.signIn.bind(controller),
  );

  fastify.get(
    '/accounts/me',
    { schema: { tags: ['accounts'], response: GetMyAccountResSchema } },
    controller.getMyAccount.bind(controller),
  );

  fastify.get(
    '/accounts/me/export',
    { schema: { tags: ['accounts'], response: ExportMyDataResSchema } },
    controller.exportMyData.bind(controller),
  );

  fastify.post(
    '/accounts/me/close',
    { schema: { tags: ['accounts'], response: CloseAccountResSchema } },
    controller.closeMyAccount.bind(controller),
  );

  done();
};
