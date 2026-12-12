import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';
import { IResult } from '@Architecture/Domain';

import { ConnectEstablishmentCommandEvent } from '@Contexts/Distribution/Application/Commands/ConnectEstablishment/ConnectEstablishmentCommandEvent';
import { DisconnectEstablishmentCommandEvent } from '@Contexts/Distribution/Application/Commands/DisconnectEstablishment/DisconnectEstablishmentCommandEvent';
import { MapRoomTypesCommandEvent } from '@Contexts/Distribution/Application/Commands/MapRoomTypes/MapRoomTypesCommandEvent';
import { PauseConnectionCommandEvent } from '@Contexts/Distribution/Application/Commands/PauseConnection/PauseConnectionCommandEvent';
import { ResumeConnectionCommandEvent } from '@Contexts/Distribution/Application/Commands/ResumeConnection/ResumeConnectionCommandEvent';
import { GetChannelActivityQueryHandler } from '@Contexts/Distribution/Application/Queries/GetChannelActivity/GetChannelActivityQueryHandler';
import { GetChannelConnectionQueryHandler } from '@Contexts/Distribution/Application/Queries/GetChannelConnection/GetChannelConnectionQueryHandler';

type Params = { Params: { id: string } };
type MappingBody = { roomTypeId: string; channelRoomTypeId: string; channelRateId: string };

/** An establishment's connection to its channel manager over HTTP (ADR 151): each command answered 202, each query read at once. */
export class FastifyConnectionsController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Connects an establishment: the operation's result is `{ id }`, the connection's. */
  async connect(req: FastifyRequest<Params & { Body: { propertyId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      ConnectEstablishmentCommandEvent.set({ establishmentId: req.params.id, propertyId: req.body.propertyId }),
    );
  }

  /** Maps the room types: the operation's result is `{ id }`. */
  async map(req: FastifyRequest<Params & { Body: { mappings: MappingBody[] } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      MapRoomTypesCommandEvent.set({ connectionId: req.params.id, mappings: req.body.mappings }),
    );
  }

  async pause(req: FastifyRequest<Params>, reply: FastifyReply) {
    return reply.acceptCommand(PauseConnectionCommandEvent.set({ connectionId: req.params.id }));
  }

  async resume(req: FastifyRequest<Params>, reply: FastifyReply) {
    return reply.acceptCommand(ResumeConnectionCommandEvent.set({ connectionId: req.params.id }));
  }

  async disconnect(req: FastifyRequest<Params>, reply: FastifyReply) {
    return reply.acceptCommand(DisconnectEstablishmentCommandEvent.set({ connectionId: req.params.id }));
  }

  /** The establishment's connection, to a member of its organisation. */
  async readConnection(req: FastifyRequest<Params>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetChannelConnectionQueryHandler)
      .handle({ establishmentId: req.params.id }, req.executionContext);
    return answer(result, req, reply);
  }

  /** The connection's activity, to a member of its organisation. */
  async readActivity(req: FastifyRequest<Params>, reply: FastifyReply) {
    const result = await this.#module
      .getQuery(GetChannelActivityQueryHandler)
      .handle({ connectionId: req.params.id }, req.executionContext);
    return answer(result, req, reply);
  }
}

/** A query's answer: its read model, or its refusal named by its rule: 401 to nobody signed in, 403 to a caller refused, 404 for none. */
function answer(result: IResult<unknown>, req: FastifyRequest, reply: FastifyReply) {
  if (result.isSuccess()) return result.data;
  const { type, message } = result.error;
  const status = type === 'NotFound' ? 404 : type === 'NotAllowed' ? (req.auth.subjectId ? 403 : 401) : 400;
  return reply.code(status).send({ error: type, message });
}
