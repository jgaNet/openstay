import { FastifyReply, FastifyRequest } from 'fastify';

import { Module } from '@Architecture/Application';

import { AddRoomTypeCommandEvent } from '@Contexts/Hotels/Application/Commands/AddRoomType/AddRoomTypeCommandEvent';
import { AddUnitsCommandEvent } from '@Contexts/Hotels/Application/Commands/AddUnits/AddUnitsCommandEvent';
import { AllotRoomsCommandEvent } from '@Contexts/Hotels/Application/Commands/AllotRooms/AllotRoomsCommandEvent';
import { AttachUnitCommandEvent } from '@Contexts/Hotels/Application/Commands/AttachUnit/AttachUnitCommandEvent';
import { BlockUnitsCommandEvent } from '@Contexts/Hotels/Application/Commands/BlockUnits/BlockUnitsCommandEvent';
import { DescribeRoomTypeCommandEvent } from '@Contexts/Hotels/Application/Commands/DescribeRoomType/DescribeRoomTypeCommandEvent';
import { TranslateRoomTypeCommandEvent } from '@Contexts/Hotels/Application/Commands/TranslateRoomType/TranslateRoomTypeCommandEvent';
import { DetachUnitCommandEvent } from '@Contexts/Hotels/Application/Commands/DetachUnit/DetachUnitCommandEvent';
import { SetRoomTypePriceCommandEvent } from '@Contexts/Hotels/Application/Commands/SetRoomTypePrice/SetRoomTypePriceCommandEvent';
import { GetAllotmentQueryHandler } from '@Contexts/Hotels/Application/Queries/GetAllotment/GetAllotmentQueryHandler';
import { GetRoomTypeQueryHandler } from '@Contexts/Hotels/Application/Queries/GetRoomType/GetRoomTypeQueryHandler';
import { GetRoomTypeOccupancyQueryHandler } from '@Contexts/Hotels/Application/Queries/GetRoomTypeOccupancy/GetRoomTypeOccupancyQueryHandler';
import { GetEstablishmentIndexQueryHandler } from '@Contexts/Hotels/Application/Queries/GetEstablishmentIndex/GetEstablishmentIndexQueryHandler';
import { SearchRoomTypesQueryHandler } from '@Contexts/Hotels/Application/Queries/SearchRoomTypes/SearchRoomTypesQueryHandler';
import { answer } from '@Contexts/Hotels/Presentation/API/REST/Controllers/FastifyEstablishmentsController';

type TypeParams = { id: string; type: string };

/**
 * The room types, their units and the allotments over HTTP (the hotels storm): each command answered 202 with its operation, followed
 * at `GET /operations/{id}`; each query read at once.
 */
export class FastifyRoomTypesController {
  #module: Module;

  constructor({ module }: { module: Module }) {
    this.#module = module;
  }

  /** Adds a room type: the operation's result is `{ id }`. */
  async addRoomType(
    req: FastifyRequest<{
      Params: { id: string };
      Body: { name: string; description: string; capacity: number; nightlyPrice: number; language?: string };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(AddRoomTypeCommandEvent.set({ establishmentId: req.params.id, ...req.body }));
  }

  /** Describes a room type again: the operation's result is `{ id }`. */
  async describeRoomType(
    req: FastifyRequest<{ Params: TypeParams; Body: { name: string; description: string; capacity: number } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      DescribeRoomTypeCommandEvent.set({ establishmentId: req.params.id, roomTypeId: req.params.type, ...req.body }),
    );
  }

  /** Writes a room type's name and description in a language: the operation's result is `{ id }` (ADR 126). */
  async translateRoomType(
    req: FastifyRequest<{ Params: TypeParams & { language: string }; Body: { name: string; description: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      TranslateRoomTypeCommandEvent.set({
        establishmentId: req.params.id,
        roomTypeId: req.params.type,
        language: req.params.language,
        name: req.body.name,
        description: req.body.description,
      }),
    );
  }

  /** Sets a room type's nightly price: the operation's result is `{ id }`. */
  async setRoomTypePrice(
    req: FastifyRequest<{ Params: TypeParams; Body: { nightlyPrice: number } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      SetRoomTypePriceCommandEvent.set({
        establishmentId: req.params.id,
        roomTypeId: req.params.type,
        nightlyPrice: req.body.nightlyPrice,
      }),
    );
  }

  /** Adds units in a batch: the operation's result is `{ unitIds }`, the new listings' ids. */
  async addUnits(req: FastifyRequest<{ Params: TypeParams; Body: { count: number } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      AddUnitsCommandEvent.set({ establishmentId: req.params.id, roomTypeId: req.params.type, count: req.body.count }),
    );
  }

  /** Attaches a listing as a unit: the operation's result is `{ unitId }`. */
  async attachUnit(req: FastifyRequest<{ Params: TypeParams; Body: { listingId: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      AttachUnitCommandEvent.set({
        establishmentId: req.params.id,
        roomTypeId: req.params.type,
        listingId: req.body.listingId,
      }),
    );
  }

  /** Detaches a unit: the operation's result is `{ unitId }`. */
  async detachUnit(req: FastifyRequest<{ Params: TypeParams & { unit: string } }>, reply: FastifyReply) {
    return reply.acceptCommand(
      DetachUnitCommandEvent.set({
        establishmentId: req.params.id,
        roomTypeId: req.params.type,
        unitId: req.params.unit,
      }),
    );
  }

  /** Blocks units in a batch: the operation's result is `{ unitIds, from, to }`. */
  async blockUnits(
    req: FastifyRequest<{ Params: TypeParams; Body: { count: number; from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(
      BlockUnitsCommandEvent.set({ establishmentId: req.params.id, roomTypeId: req.params.type, ...req.body }),
    );
  }

  /** Allots rooms of a type to a stay: the operation's result is `{ id, unitIds }`. */
  async allotRooms(
    req: FastifyRequest<{
      Params: { type: string };
      Body: { rooms: number; from: string; to: string; guests: number };
    }>,
    reply: FastifyReply,
  ) {
    return reply.acceptCommand(AllotRoomsCommandEvent.set({ roomTypeId: req.params.type, ...req.body }));
  }

  /** The room types a traveller searches: anyone reads it. The guests are read as a number here, the rest by the domain. */
  async searchRoomTypes(
    req: FastifyRequest<{
      Querystring: {
        city?: string;
        south?: string;
        west?: string;
        north?: string;
        east?: string;
        from?: string;
        to?: string;
        guests?: string;
      };
    }>,
    reply: FastifyReply,
  ) {
    const { guests, ...rest } = req.query;
    const result = await this.#module.getQuery(SearchRoomTypesQueryHandler).handle(
      {
        ...rest,
        guests: guests === undefined ? undefined : Number(guests),
        acceptLanguage: (req.headers['accept-language'] as string | undefined) ?? null,
      },
      req.executionContext,
    );
    return answer(result, reply);
  }

  /** Every establishment the search of room types can show, wherever it is (ADR 136): anyone reads it, and it refuses nothing. */
  async readEstablishmentIndex(req: FastifyRequest, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetEstablishmentIndexQueryHandler).handle({}, req.executionContext);
    return answer(result, reply);
  }

  /** One room type, with its units' listing ids: read as its establishment is. */
  async readRoomType(req: FastifyRequest<{ Params: TypeParams }>, reply: FastifyReply) {
    const result = await this.#module.getQuery(GetRoomTypeQueryHandler).handle(
      {
        establishmentId: req.params.id,
        roomTypeId: req.params.type,
        acceptLanguage: (req.headers['accept-language'] as string | undefined) ?? null,
      },
      req.executionContext,
    );
    return answer(result, reply);
  }

  /** A room type's occupancy, night by night, for a member of its organisation. */
  async readOccupancy(
    req: FastifyRequest<{ Params: TypeParams; Querystring: { from: string; to: string } }>,
    reply: FastifyReply,
  ) {
    if (!req.auth.subjectId) return reply.code(401).send({ error: 'NotAllowed', message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetRoomTypeOccupancyQueryHandler)
      .handle(
        { establishmentId: req.params.id, roomTypeId: req.params.type, from: req.query.from, to: req.query.to },
        req.executionContext,
      );
    return answer(result, reply);
  }

  /** An allotment, for the account that asked for it. */
  async readAllotment(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) {
    if (!req.auth.subjectId) return reply.code(401).send({ error: 'NotAllowed', message: 'Authentication required' });
    const result = await this.#module
      .getQuery(GetAllotmentQueryHandler)
      .handle({ allotmentId: req.params.id }, req.executionContext);
    return answer(result, reply);
  }
}
