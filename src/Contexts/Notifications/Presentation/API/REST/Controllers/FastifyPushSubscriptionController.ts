import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SubscribeToPushCommandEvent } from '@Contexts/Notifications/Application/Commands/SubscribeToPush/SubscribeToPushCommandEvent';
import { UnsubscribeFromPushCommandEvent } from '@Contexts/Notifications/Application/Commands/UnsubscribeFromPush/UnsubscribeFromPushCommandEvent';
import { GetPushKeyQueryHandler } from '@Contexts/Notifications/Application/Queries/GetPushKey/GetPushKeyQueryHandler';

/** The devices an account subscribes to its push notices, over HTTP (ADR 128). A refusal is named by its rule. */
export class FastifyPushSubscriptionController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** The key a browser subscribes with: anyone may read it. */
  async key(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetPushKeyQueryHandler).handle(undefined, req.executionContext);
    if (result.isFailure()) return reply.code(404).send({ message: result.error.message });
    return result.data;
  }

  /** Answered at once, since the page keeps the id to turn the device off later: `201 { id }`. */
  async subscribe(
    req: FastifyRequest<{ Body: { endpoint: string; keys: { p256dh: string; auth: string } } }>,
    reply: FastifyReply,
  ) {
    const { endpoint, keys } = req.body;
    return reply.awaitCommand(
      SubscribeToPushCommandEvent.set({ endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } }),
      { status: 201 },
    );
  }

  async unsubscribe(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(UnsubscribeFromPushCommandEvent.set({ subscriptionId: req.params.id }));
  }
}
