import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { AccountController } from '@Contexts/Accounts/Presentation/API/REST/Controllers/AccountController';
import {
  AccountResSchema,
  IdResSchema,
  TravellerExportResSchema,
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
    '/accounts',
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
    '/accounts/login',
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
    '/accounts/me',
    {
      schema: {
        tags: ['accounts'],
        response: { 200: AccountResSchema },
      },
    },
    accountController.me.bind(accountController),
  );

  fastify.get(
    '/accounts/me/export',
    {
      schema: {
        tags: ['accounts'],
        response: { 200: TravellerExportResSchema },
      },
    },
    accountController.exportMyData.bind(accountController),
  );

  fastify.post(
    '/accounts/me/close',
    {
      schema: {
        tags: ['accounts'],
        response: { 204: { type: 'null' } },
      },
    },
    accountController.close.bind(accountController),
  );

  done();
};
