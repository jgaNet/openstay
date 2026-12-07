import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { DescribeEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/DescribeEstablishment/DescribeEstablishmentCommandEvent';
import { LocateEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/LocateEstablishment/LocateEstablishmentCommandEvent';
import { TranslateEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/TranslateEstablishment/TranslateEstablishmentCommandEvent';
import { OpenEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/OpenEstablishment/OpenEstablishmentCommandEvent';
import { PublishEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/PublishEstablishment/PublishEstablishmentCommandEvent';
import { GetEstablishmentQueryHandler } from '@Contexts/Hotels/Application/Queries/GetEstablishment/GetEstablishmentQueryHandler';
import { GetMyEstablishmentsQueryHandler } from '@Contexts/Hotels/Application/Queries/GetMyEstablishments/GetMyEstablishmentsQueryHandler';

type ReceptionHoursBody = { from: string; to: string } | null;

/** The establishments over HTTP (the hotels storm): each command answered 202 with its operation, each query read at once. */
export class FastifyEstablishmentsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Opens an establishment: the operation's result is `{ id }`. */
  async openEstablishment(
    req: FastifyRequest<{
      Body: {
        organisationId: string;
        name: string;
        description: string;
        address: string;
        city: string;
        country: string;
        currency?: string;
        receptionHours?: ReceptionHoursBody;
        language?: string;
      };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(OpenEstablishmentCommandEvent.set({ ...req.body }));
  }

  /** Describes an establishment again: the operation's result is `{ id }`. */
  async describeEstablishment(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { name: string; description: string; address: string; receptionHours?: ReceptionHoursBody };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(DescribeEstablishmentCommandEvent.set({ establishmentId: req.params.id, ...req.body }));
  }

  /** Writes an establishment's description in a language: the operation's result is `{ id }` (ADR 126). */
  async translateEstablishment(
    req: FastifyRequest<{ Params: { id: string; language: string }; Body: { description: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      TranslateEstablishmentCommandEvent.set({
        establishmentId: req.params.id,
        language: req.params.language,
        description: req.body.description,
      }),
    );
  }

  /** Places an establishment on the map, and every unit of it with it: the operation's result is `{ id }`. */
  async locateEstablishment(
    req: FastifyRequest<{ Params: { id: string }; Body: { latitude: number; longitude: number } }>,
    reply: FastifyReply,
  ) {
    const { latitude, longitude } = req.body;
    return reply.acceptCommand(
      LocateEstablishmentCommandEvent.set({ establishmentId: req.params.id, latitude, longitude }),
    );
  }

  /** Publishes an establishment: the operation's result is `{ id }`. */
  async publishEstablishment(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(PublishEstablishmentCommandEvent.set({ establishmentId: req.params.id }));
  }

  /** One establishment, with its room types: anyone reads a published one, a member of its organisation a draft. */
  async readEstablishment(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetEstablishmentQueryHandler).handle(
      {
        establishmentId: req.params.id,
        acceptLanguage: (req.headers['accept-language'] as string | undefined) ?? null,
      },
      req.executionContext,
    );
    return answer(result, reply);
  }

  /** The establishments of the signed-in account's organisations. */
  async readMyEstablishments(req: FastifyRequest, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ error: 'NotAllowed', message: 'Authentication required' });
    const result = await this.#module.getQuery(GetMyEstablishmentsQueryHandler).handle({}, req.executionContext);
    return answer(result, reply);
  }
}

/** A query's answer: its read model, or its refusal named by its rule, with the status the rule's kind has. */
export function answer(result: IResult<unknown>, reply: FastifyReply) {
  if (result.isSuccess()) return result.data;
  const { type, message } = result.error;
  const status = type === 'NotFound' ? 404 : type === 'NotAllowed' || type === 'NotAnEstablishmentMember' ? 403 : 400;
  return reply.code(status).send({ error: type, message });
}
