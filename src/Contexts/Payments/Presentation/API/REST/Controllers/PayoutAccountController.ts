import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { Exception, NotAllowedException, NotFoundException, UnknownException } from '@Architecture/Domain';
import { answerAtOnce } from '@Architecture/Presentation/answerAtOnce';

import {
  OpenPayoutAccountCommandEvent,
  OpenPayoutAccountCommandHandler,
  SetPayoutScheduleCommandEvent,
  SetPayoutScheduleCommandHandler,
} from '@Contexts/Payments/Application/Commands';
import { GetPayoutAccountQueryHandler, GetPayoutScheduleQueryHandler } from '@Contexts/Payments/Application/Queries';
import {
  InvalidPayoutSchedule,
  InvalidPayoutWeekday,
  NoPayoutAccount,
  NotAHost,
  PaymentProviderUnavailable,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountExceptions';

/** The host's payout account: opened at once with the provider, or the one already open; read by the host alone. */
export class PayoutAccountController {
  readonly #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  async open(req: FastifyRequest, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(OpenPayoutAccountCommandHandler),
      OpenPayoutAccountCommandEvent.set({}),
      req.executionContext,
    );
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async get(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetPayoutAccountQueryHandler).handle(undefined, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  async setSchedule(req: FastifyRequest<{ Body: { schedule: string; weekday?: string | null } }>, reply: FastifyReply) {
    const result = await answerAtOnce(
      this.#module.getCommand(SetPayoutScheduleCommandHandler),
      SetPayoutScheduleCommandEvent.set({ schedule: req.body.schedule, weekday: req.body.weekday }),
      req.executionContext,
    );
    if (result.isFailure()) return this.refuse(reply, result.error);
    reply.code(204);
    return undefined;
  }

  async getSchedule(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetPayoutScheduleQueryHandler).handle(undefined, req.executionContext);
    return result.isFailure() ? this.refuse(reply, result.error) : result.data;
  }

  private refuse(reply: FastifyReply, error: Exception) {
    if (error instanceof NotAllowedException) reply.code(401);
    else if (error instanceof NotFoundException) reply.code(404);
    else if (error instanceof NotAHost) reply.code(403);
    else if (error instanceof PaymentProviderUnavailable) reply.code(503);
    else if (error instanceof InvalidPayoutSchedule || error instanceof InvalidPayoutWeekday) reply.code(422);
    else if (error instanceof NoPayoutAccount) reply.code(409);
    else if (error instanceof UnknownException) reply.code(500);
    else reply.code(409);

    return { message: error.message };
  }
}
