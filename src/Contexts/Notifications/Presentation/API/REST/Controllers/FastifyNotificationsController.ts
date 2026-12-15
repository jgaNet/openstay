import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { MarkNotificationsReadCommandEvent } from '@Contexts/Notifications/Application/Commands/MarkNotificationsRead/MarkNotificationsReadCommandEvent';
import { GetMyNotificationsQueryHandler } from '@Contexts/Notifications/Application/Queries/GetMyNotifications/GetMyNotificationsQueryHandler';

/** A signed-in account's notifications over HTTP: its latest, each new or read, and the mark of how far it has read. */
export class FastifyNotificationsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** The account's latest notifications, newest first, and how many are new. */
  async mine(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetMyNotificationsQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }

  /** Marks the account's notifications read up to one of them; its outcome is read on the operation. */
  async read(req: FastifyRequest<{ Body: { upTo: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(MarkNotificationsReadCommandEvent.set({ upTo: req.body.upTo }));
  }
}
