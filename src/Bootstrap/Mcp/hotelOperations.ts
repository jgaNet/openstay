import { Result } from '@Architecture/Domain';

import { AddRoomTypeCommandEvent } from '@Contexts/Hotels/Application/Commands/AddRoomType/AddRoomTypeCommandEvent';
import { AddUnitsCommandEvent } from '@Contexts/Hotels/Application/Commands/AddUnits/AddUnitsCommandEvent';
import { AllotRoomsCommandEvent } from '@Contexts/Hotels/Application/Commands/AllotRooms/AllotRoomsCommandEvent';
import { BlockUnitsCommandEvent } from '@Contexts/Hotels/Application/Commands/BlockUnits/BlockUnitsCommandEvent';
import { LocateEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/LocateEstablishment/LocateEstablishmentCommandEvent';
import { OpenEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/OpenEstablishment/OpenEstablishmentCommandEvent';
import { SetRoomTypePriceCommandEvent } from '@Contexts/Hotels/Application/Commands/SetRoomTypePrice/SetRoomTypePriceCommandEvent';
import { TranslateEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/TranslateEstablishment/TranslateEstablishmentCommandEvent';
import { TranslateRoomTypeCommandEvent } from '@Contexts/Hotels/Application/Commands/TranslateRoomType/TranslateRoomTypeCommandEvent';
import { GetEstablishmentQueryHandler } from '@Contexts/Hotels/Application/Queries/GetEstablishment/GetEstablishmentQueryHandler';
import { GetRoomTypeQueryHandler } from '@Contexts/Hotels/Application/Queries/GetRoomType/GetRoomTypeQueryHandler';
import { SearchRoomTypesQueryHandler } from '@Contexts/Hotels/Application/Queries/SearchRoomTypes/SearchRoomTypesQueryHandler';
import {
  AddRoomTypeBodySchema,
  AddUnitsBodySchema,
  AddUnitsResultSchema,
  AllotRoomsBodySchema,
  AllotRoomsResultSchema,
  BlockUnitsBodySchema,
  BlockUnitsResultSchema,
  GetRoomTypeResSchema,
  IdResultSchema,
  LocateEstablishmentBodySchema,
  OpenEstablishmentBodySchema,
  SearchRoomTypesQuerySchema,
  SearchRoomTypesResSchema,
  SetRoomTypePriceBodySchema,
  GetEstablishmentResSchema,
  TranslateEstablishmentBodySchema,
  TranslateRoomTypeBodySchema,
} from '@Contexts/Hotels/Presentation/API/REST/Routes/hotels.routes.schema';

import {
  answer,
  listed,
  num,
  Operation,
  outcomeOf,
  str,
  underPath,
  withLanguage,
  type Answers,
  type JsonSchema,
} from './table';

/**
 * Hotels (the hotels storm, ADR 109): the traveller searches room types, reads one with the units it quotes, and is allotted free
 * units; the host opens an establishment, adds a type, its units in a batch, prices and blocks them by the type. Each command is
 * published and waited for, and answers the operation's result, which the result schema projects.
 */
export const hotelOperations: Operation[] = [
  {
    name: 'SearchRoomTypes',
    kind: 'query',
    context: 'Hotels',
    anonymous: true,
    idempotent: true,
    input: withLanguage(SearchRoomTypesQuerySchema as unknown as JsonSchema),
    output: answer(SearchRoomTypesResSchema as unknown as Answers),
    // The guests are read as a number here, as the route's controller reads its query string.
    async run(input, context, application) {
      const { guests, language, ...rest } = input;
      const result = await application
        .getModule('Hotels')
        .getQuery(SearchRoomTypesQueryHandler)
        .handle(
          { ...rest, guests: guests === undefined ? undefined : Number(guests), acceptLanguage: str(language) ?? null },
          context,
        );
      return result.isFailure() ? result : Result.ok(listed(result.data));
    },
  },
  {
    name: 'GetRoomType',
    kind: 'query',
    context: 'Hotels',
    anonymous: true,
    idempotent: true,
    input: withLanguage({
      type: 'object',
      required: ['establishmentId', 'roomTypeId'],
      properties: { establishmentId: { type: 'string' }, roomTypeId: { type: 'string' } },
    }),
    output: answer(GetRoomTypeResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Hotels')
        .getQuery(GetRoomTypeQueryHandler)
        .handle(
          {
            establishmentId: String(input.establishmentId),
            roomTypeId: String(input.roomTypeId),
            acceptLanguage: str(input.language) ?? null,
          },
          context,
        );
    },
  },
  {
    name: 'GetEstablishment',
    kind: 'query',
    context: 'Hotels',
    anonymous: true,
    idempotent: true,
    input: withLanguage({
      type: 'object',
      required: ['establishmentId'],
      properties: { establishmentId: { type: 'string' } },
    }),
    output: answer(GetEstablishmentResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Hotels')
        .getQuery(GetEstablishmentQueryHandler)
        .handle(
          { establishmentId: String(input.establishmentId), acceptLanguage: str(input.language) ?? null },
          context,
        );
    },
  },
  {
    name: 'AllotRooms',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['roomTypeId'], AllotRoomsBodySchema as unknown as JsonSchema),
    output: AllotRoomsResultSchema as unknown as JsonSchema,
    command: input =>
      AllotRoomsCommandEvent.set({
        roomTypeId: String(input.roomTypeId),
        rooms: num(input.rooms),
        from: String(input.from),
        to: String(input.to),
        guests: num(input.guests),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'OpenEstablishment',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: OpenEstablishmentBodySchema as unknown as JsonSchema,
    output: IdResultSchema as unknown as JsonSchema,
    command: input => OpenEstablishmentCommandEvent.set(input as unknown as OpenEstablishmentCommandEvent['payload']),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'TranslateEstablishment',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: true,
    input: underPath(['establishmentId', 'language'], TranslateEstablishmentBodySchema as unknown as JsonSchema),
    output: IdResultSchema as unknown as JsonSchema,
    command: input =>
      TranslateEstablishmentCommandEvent.set({
        establishmentId: String(input.establishmentId),
        language: String(input.language),
        description: String(input.description),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'TranslateRoomType',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: true,
    input: underPath(
      ['establishmentId', 'roomTypeId', 'language'],
      TranslateRoomTypeBodySchema as unknown as JsonSchema,
    ),
    output: IdResultSchema as unknown as JsonSchema,
    command: input =>
      TranslateRoomTypeCommandEvent.set({
        establishmentId: String(input.establishmentId),
        roomTypeId: String(input.roomTypeId),
        language: String(input.language),
        name: String(input.name),
        description: String(input.description),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'LocateEstablishment',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId'], LocateEstablishmentBodySchema as unknown as JsonSchema),
    output: IdResultSchema as unknown as JsonSchema,
    command: input =>
      LocateEstablishmentCommandEvent.set({
        establishmentId: String(input.establishmentId),
        latitude: num(input.latitude),
        longitude: num(input.longitude),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'AddRoomType',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId'], AddRoomTypeBodySchema as unknown as JsonSchema),
    output: IdResultSchema as unknown as JsonSchema,
    command: input =>
      AddRoomTypeCommandEvent.set({
        establishmentId: String(input.establishmentId),
        name: String(input.name),
        description: String(input.description),
        capacity: num(input.capacity),
        nightlyPrice: num(input.nightlyPrice),
        ...(input.language === undefined || input.language === null ? {} : { language: String(input.language) }),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'AddUnits',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId', 'roomTypeId'], AddUnitsBodySchema as unknown as JsonSchema),
    output: AddUnitsResultSchema as unknown as JsonSchema,
    command: input =>
      AddUnitsCommandEvent.set({
        establishmentId: String(input.establishmentId),
        roomTypeId: String(input.roomTypeId),
        count: num(input.count),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'SetRoomTypePrice',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId', 'roomTypeId'], SetRoomTypePriceBodySchema as unknown as JsonSchema),
    output: IdResultSchema as unknown as JsonSchema,
    command: input =>
      SetRoomTypePriceCommandEvent.set({
        establishmentId: String(input.establishmentId),
        roomTypeId: String(input.roomTypeId),
        nightlyPrice: num(input.nightlyPrice),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'BlockUnits',
    kind: 'command',
    context: 'Hotels',
    anonymous: false,
    idempotent: false,
    input: underPath(['establishmentId', 'roomTypeId'], BlockUnitsBodySchema as unknown as JsonSchema),
    output: BlockUnitsResultSchema as unknown as JsonSchema,
    command: input =>
      BlockUnitsCommandEvent.set({
        establishmentId: String(input.establishmentId),
        roomTypeId: String(input.roomTypeId),
        count: num(input.count),
        from: String(input.from),
        to: String(input.to),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
];
