import { FastifyInstance } from 'fastify';

import { Module } from '@Architecture/Application';

import { FastifyEstablishmentsController } from '@Contexts/Hotels/Presentation/API/REST/Controllers/FastifyEstablishmentsController';
import { FastifyRoomTypesController } from '@Contexts/Hotels/Presentation/API/REST/Controllers/FastifyRoomTypesController';
import {
  AcceptedResSchema,
  AddRoomTypeBodySchema,
  AddUnitsBodySchema,
  AllotmentParamsSchema,
  AllotRoomsBodySchema,
  AllottedTypeParamsSchema,
  AttachUnitBodySchema,
  BlockUnitsBodySchema,
  DescribeEstablishmentBodySchema,
  DescribeRoomTypeBodySchema,
  EstablishmentParamsSchema,
  GetAllotmentResSchema,
  GetEstablishmentResSchema,
  GetMyEstablishmentsResSchema,
  GetOccupancyResSchema,
  GetRoomTypeResSchema,
  LocateEstablishmentBodySchema,
  OccupancyQuerySchema,
  OpenEstablishmentBodySchema,
  RoomTypeParamsSchema,
  SearchRoomTypesQuerySchema,
  SearchRoomTypesResSchema,
  EstablishmentIndexResSchema,
  SetRoomTypePriceBodySchema,
  EstablishmentLanguageParamsSchema,
  RoomTypeLanguageParamsSchema,
  TranslateEstablishmentBodySchema,
  TranslateRoomTypeBodySchema,
  UnitParamsSchema,
} from '@Contexts/Hotels/Presentation/API/REST/Routes/hotels.routes.schema';

/** Mounted at the root, with the full paths: the establishments, their room types and units, the search and the allotments. */
export const hotelRoutes = function (
  fastify: FastifyInstance,
  { hotelsModule }: { hotelsModule: Module },
  done: () => void,
) {
  const establishments = new FastifyEstablishmentsController({ module: hotelsModule });
  const roomTypes = new FastifyRoomTypesController({ module: hotelsModule });

  fastify.post(
    '/establishments',
    { schema: { tags: ['hotels'], body: OpenEstablishmentBodySchema, response: AcceptedResSchema } },
    establishments.openEstablishment.bind(establishments),
  );

  fastify.get(
    '/establishments/mine',
    { schema: { tags: ['hotels'], response: GetMyEstablishmentsResSchema } },
    establishments.readMyEstablishments.bind(establishments),
  );

  fastify.get(
    '/establishments/:id',
    { schema: { tags: ['hotels'], params: EstablishmentParamsSchema, response: GetEstablishmentResSchema } },
    establishments.readEstablishment.bind(establishments),
  );

  fastify.put(
    '/establishments/:id',
    {
      schema: {
        tags: ['hotels'],
        params: EstablishmentParamsSchema,
        body: DescribeEstablishmentBodySchema,
        response: AcceptedResSchema,
      },
    },
    establishments.describeEstablishment.bind(establishments),
  );

  fastify.put(
    '/establishments/:id/translations/:language',
    {
      schema: {
        tags: ['hotels'],
        params: EstablishmentLanguageParamsSchema,
        body: TranslateEstablishmentBodySchema,
        response: AcceptedResSchema,
      },
    },
    establishments.translateEstablishment.bind(establishments),
  );

  fastify.put(
    '/establishments/:id/location',
    {
      schema: {
        tags: ['hotels'],
        params: EstablishmentParamsSchema,
        body: LocateEstablishmentBodySchema,
        response: AcceptedResSchema,
      },
    },
    establishments.locateEstablishment.bind(establishments),
  );

  fastify.post(
    '/establishments/:id/publish',
    { schema: { tags: ['hotels'], params: EstablishmentParamsSchema, response: AcceptedResSchema } },
    establishments.publishEstablishment.bind(establishments),
  );

  fastify.post(
    '/establishments/:id/room-types',
    {
      schema: {
        tags: ['hotels'],
        params: EstablishmentParamsSchema,
        body: AddRoomTypeBodySchema,
        response: AcceptedResSchema,
      },
    },
    roomTypes.addRoomType.bind(roomTypes),
  );

  fastify.get(
    '/establishments/:id/room-types/:type',
    { schema: { tags: ['hotels'], params: RoomTypeParamsSchema, response: GetRoomTypeResSchema } },
    roomTypes.readRoomType.bind(roomTypes),
  );

  fastify.put(
    '/establishments/:id/room-types/:type',
    {
      schema: {
        tags: ['hotels'],
        params: RoomTypeParamsSchema,
        body: DescribeRoomTypeBodySchema,
        response: AcceptedResSchema,
      },
    },
    roomTypes.describeRoomType.bind(roomTypes),
  );

  fastify.put(
    '/establishments/:id/room-types/:type/translations/:language',
    {
      schema: {
        tags: ['hotels'],
        params: RoomTypeLanguageParamsSchema,
        body: TranslateRoomTypeBodySchema,
        response: AcceptedResSchema,
      },
    },
    roomTypes.translateRoomType.bind(roomTypes),
  );

  fastify.put(
    '/establishments/:id/room-types/:type/price',
    {
      schema: {
        tags: ['hotels'],
        params: RoomTypeParamsSchema,
        body: SetRoomTypePriceBodySchema,
        response: AcceptedResSchema,
      },
    },
    roomTypes.setRoomTypePrice.bind(roomTypes),
  );

  fastify.post(
    '/establishments/:id/room-types/:type/units',
    {
      schema: { tags: ['hotels'], params: RoomTypeParamsSchema, body: AddUnitsBodySchema, response: AcceptedResSchema },
    },
    roomTypes.addUnits.bind(roomTypes),
  );

  fastify.post(
    '/establishments/:id/room-types/:type/units/attach',
    {
      schema: {
        tags: ['hotels'],
        params: RoomTypeParamsSchema,
        body: AttachUnitBodySchema,
        response: AcceptedResSchema,
      },
    },
    roomTypes.attachUnit.bind(roomTypes),
  );

  fastify.post(
    '/establishments/:id/room-types/:type/units/:unit/detach',
    { schema: { tags: ['hotels'], params: UnitParamsSchema, response: AcceptedResSchema } },
    roomTypes.detachUnit.bind(roomTypes),
  );

  fastify.post(
    '/establishments/:id/room-types/:type/block',
    {
      schema: {
        tags: ['hotels'],
        params: RoomTypeParamsSchema,
        body: BlockUnitsBodySchema,
        response: AcceptedResSchema,
      },
    },
    roomTypes.blockUnits.bind(roomTypes),
  );

  fastify.get(
    '/establishments/:id/room-types/:type/occupancy',
    {
      schema: {
        tags: ['hotels'],
        params: RoomTypeParamsSchema,
        querystring: OccupancyQuerySchema,
        response: GetOccupancyResSchema,
      },
    },
    roomTypes.readOccupancy.bind(roomTypes),
  );

  fastify.get(
    '/room-types',
    { schema: { tags: ['hotels'], querystring: SearchRoomTypesQuerySchema, response: SearchRoomTypesResSchema } },
    roomTypes.searchRoomTypes.bind(roomTypes),
  );

  // Every establishment the search of room types can show: what the job that writes the site's indexable pages reads (ADR 136).
  fastify.get(
    '/establishment-index',
    { schema: { tags: ['hotels'], response: EstablishmentIndexResSchema } },
    roomTypes.readEstablishmentIndex.bind(roomTypes),
  );

  fastify.post(
    '/room-types/:type/allotments',
    {
      schema: {
        tags: ['hotels'],
        params: AllottedTypeParamsSchema,
        body: AllotRoomsBodySchema,
        response: AcceptedResSchema,
      },
    },
    roomTypes.allotRooms.bind(roomTypes),
  );

  fastify.get(
    '/allotments/:id',
    { schema: { tags: ['hotels'], params: AllotmentParamsSchema, response: GetAllotmentResSchema } },
    roomTypes.readAllotment.bind(roomTypes),
  );

  done();
};
