import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { SetNoticePreferencesCommandEvent } from '@Contexts/Notifications/Application/Commands/SetNoticePreferences/SetNoticePreferencesCommandEvent';
import { GetNoticePreferencesQueryHandler } from '@Contexts/Notifications/Application/Queries/GetNoticePreferences/GetNoticePreferencesQueryHandler';

/** Notice preferences over HTTP (request 75): a signed-in account reads and changes its own. A refusal is named by its rule. */
export class FastifyNoticePreferencesController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Changes the account's preferences: the kinds named take their values, the others keep theirs. Answered once the change is made. */
  async setMyNotices(req: FastifyRequest<{ Body: Record<string, boolean> }>, reply: FastifyReply) {
    return reply.awaitCommand(SetNoticePreferencesCommandEvent.set({ changes: req.body }));
  }

  /** The account's preferences: every kind of notice with its value. */
  async getMyNotices(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ message: 'Authentication required' });
    const result = await this.#module.getQuery(GetNoticePreferencesQueryHandler).handle({}, req.executionContext);
    if (result.isFailure()) return reply.code(403).send({ message: result.error.message });
    return result.data;
  }
}
