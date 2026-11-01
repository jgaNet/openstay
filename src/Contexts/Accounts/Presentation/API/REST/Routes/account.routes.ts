import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { Authentication } from '@Contexts/Accounts/Application/Authentication/Authentication';
import { FastifyAccountController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/FastifyAccountController';
import {
  GetMyAccountResSchema,
  SignInBodySchema,
  SignInResSchema,
  SignUpBodySchema,
  SignUpResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/account.routes.schema';

export const accountRoutes = function (
  fastify: FastifyInstance,
  { accountsModule, authentication }: { accountsModule: Module; authentication: Authentication },
  done: () => void,
) {
  const controller = new FastifyAccountController({ module: accountsModule, authentication });

  fastify.post(
    '/',
    { schema: { tags: ['accounts'], body: SignUpBodySchema, response: SignUpResSchema } },
    controller.signUp.bind(controller),
  );
  fastify.post(
    '/login',
    { schema: { tags: ['accounts'], body: SignInBodySchema, response: SignInResSchema } },
    controller.signIn.bind(controller),
  );
  fastify.get(
    '/me',
    { schema: { tags: ['accounts'], response: GetMyAccountResSchema } },
    controller.getMyAccount.bind(controller),
  );

  done();
};
