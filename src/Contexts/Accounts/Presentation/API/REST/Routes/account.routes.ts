import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { AccountController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/AccountController';
import {
  AccountResSchema,
  IdResSchema,
  SignInBodySchema,
  SignUpBodySchema,
  TokenResSchema,
} from '@Contexts/Accounts/Presentation/API/REST/Routes/account.routes.schema';

export const accountRoutes = function (
  fastify: FastifyInstance,
  { accountsModule }: { accountsModule: Module },
  done: () => void,
) {
  const accountController = new AccountController({ module: accountsModule });

  fastify.post(
    '/',
    {
      schema: {
        tags: ['accounts'],
        body: SignUpBodySchema,
        response: { 201: IdResSchema },
      },
    },
    accountController.signUp.bind(accountController),
  );

  fastify.post(
    '/login',
    {
      schema: {
        tags: ['accounts'],
        body: SignInBodySchema,
        response: { 200: TokenResSchema },
      },
    },
    accountController.signIn.bind(accountController),
  );

  fastify.get(
    '/me',
    {
      schema: {
        tags: ['accounts'],
        response: { 200: AccountResSchema },
      },
    },
    accountController.me.bind(accountController),
  );

  done();
};
