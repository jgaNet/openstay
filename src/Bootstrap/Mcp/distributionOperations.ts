import { ConnectEstablishmentCommandEvent } from '@Contexts/Distribution/Application/Commands/ConnectEstablishment/ConnectEstablishmentCommandEvent';
import { DisconnectEstablishmentCommandEvent } from '@Contexts/Distribution/Application/Commands/DisconnectEstablishment/DisconnectEstablishmentCommandEvent';
import { MapRoomTypesCommandEvent } from '@Contexts/Distribution/Application/Commands/MapRoomTypes/MapRoomTypesCommandEvent';
import { PauseConnectionCommandEvent } from '@Contexts/Distribution/Application/Commands/PauseConnection/PauseConnectionCommandEvent';
import { ResumeConnectionCommandEvent } from '@Contexts/Distribution/Application/Commands/ResumeConnection/ResumeConnectionCommandEvent';
import { GetChannelActivityQueryHandler } from '@Contexts/Distribution/Application/Queries/GetChannelActivity/GetChannelActivityQueryHandler';
import { GetChannelConnectionQueryHandler } from '@Contexts/Distribution/Application/Queries/GetChannelConnection/GetChannelConnectionQueryHandler';
import {
  ConnectEstablishmentBodySchema,
  GetChannelActivityResSchema,
  GetChannelConnectionResSchema,
  ConnectResultSchema,
  IdResultSchema,
  MapRoomTypesBodySchema,
} from '@Contexts/Distribution/Presentation/API/REST/Routes/distribution.routes.schema';

import { answer, Operation, outcomeOf, withId, type Answers, type JsonSchema } from './table';

/** A command on a connection named by its id and nothing else: pause, resume, disconnect. */
const onConnection = (
  name: string,
  command: (input: Record<string, unknown>) => ReturnType<Exclude<Operation['command'], undefined>>,
): Operation => ({
  name,
  kind: 'command',
  context: 'Distribution',
  anonymous: false,
  idempotent: false,
  input: { type: 'object', required: ['connectionId'], properties: { connectionId: { type: 'string' } } },
  output: IdResultSchema as unknown as JsonSchema,
  command,
  async run(input, context) {
    return outcomeOf(this.command!(input), context);
  },
});

/**
 * Distribution (the hotel-distribution storm, ADR 151): the owner or a manager of an establishment connects it to its property in the
 * channel manager, maps its room types, pauses, resumes and disconnects the connection, and reads it and its activity. Each command is
 * published and waited for, and answers the operation's result, which the result schema projects. The channel manager's webhook is not a
 * tool: only the channel manager sends it.
 */
export const distributionOperations: Operation[] = [
  {
    name: 'ConnectEstablishment',
    kind: 'command',
    context: 'Distribution',
    anonymous: false,
    idempotent: false,
    input: withId('establishmentId', ConnectEstablishmentBodySchema as unknown as JsonSchema),
    output: ConnectResultSchema as unknown as JsonSchema,
    command: input =>
      ConnectEstablishmentCommandEvent.set({
        establishmentId: String(input.establishmentId),
        propertyId: String(input.propertyId),
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  {
    name: 'MapRoomTypes',
    kind: 'command',
    context: 'Distribution',
    anonymous: false,
    idempotent: false,
    input: withId('connectionId', MapRoomTypesBodySchema as unknown as JsonSchema),
    output: IdResultSchema as unknown as JsonSchema,
    command: input =>
      MapRoomTypesCommandEvent.set({
        connectionId: String(input.connectionId),
        mappings: input.mappings as { roomTypeId: string; channelRoomTypeId: string; channelRateId: string }[],
      }),
    async run(input, context) {
      return outcomeOf(this.command!(input), context);
    },
  },
  onConnection('PauseConnection', input =>
    PauseConnectionCommandEvent.set({ connectionId: String(input.connectionId) }),
  ),
  onConnection('ResumeConnection', input =>
    ResumeConnectionCommandEvent.set({ connectionId: String(input.connectionId) }),
  ),
  onConnection('DisconnectEstablishment', input =>
    DisconnectEstablishmentCommandEvent.set({ connectionId: String(input.connectionId) }),
  ),
  {
    name: 'GetChannelConnection',
    kind: 'query',
    context: 'Distribution',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['establishmentId'], properties: { establishmentId: { type: 'string' } } },
    output: answer(GetChannelConnectionResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Distribution')
        .getQuery(GetChannelConnectionQueryHandler)
        .handle({ establishmentId: String(input.establishmentId) }, context);
    },
  },
  {
    name: 'GetChannelActivity',
    kind: 'query',
    context: 'Distribution',
    anonymous: false,
    idempotent: true,
    input: { type: 'object', required: ['connectionId'], properties: { connectionId: { type: 'string' } } },
    output: answer(GetChannelActivityResSchema as unknown as Answers),
    async run(input, context, application) {
      return application
        .getModule('Distribution')
        .getQuery(GetChannelActivityQueryHandler)
        .handle({ connectionId: String(input.connectionId) }, context);
    },
  },
];
