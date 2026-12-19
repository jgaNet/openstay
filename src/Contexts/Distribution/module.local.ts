import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';
import {
  BookingAcceptedIntegrationEvent,
  BookingCancelledIntegrationEvent,
  BookingConfirmedIntegrationEvent,
  BookingDatesChangedIntegrationEvent,
  BookingLapsedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { ConnectEstablishmentCommandEvent } from '@Contexts/Distribution/Application/Commands/ConnectEstablishment/ConnectEstablishmentCommandEvent';
import { ConnectEstablishmentCommandHandler } from '@Contexts/Distribution/Application/Commands/ConnectEstablishment/ConnectEstablishmentCommandHandler';
import { DisconnectEstablishmentCommandEvent } from '@Contexts/Distribution/Application/Commands/DisconnectEstablishment/DisconnectEstablishmentCommandEvent';
import { DisconnectEstablishmentCommandHandler } from '@Contexts/Distribution/Application/Commands/DisconnectEstablishment/DisconnectEstablishmentCommandHandler';
import { MapRoomTypesCommandEvent } from '@Contexts/Distribution/Application/Commands/MapRoomTypes/MapRoomTypesCommandEvent';
import { MapRoomTypesCommandHandler } from '@Contexts/Distribution/Application/Commands/MapRoomTypes/MapRoomTypesCommandHandler';
import { PauseConnectionCommandEvent } from '@Contexts/Distribution/Application/Commands/PauseConnection/PauseConnectionCommandEvent';
import { PauseConnectionCommandHandler } from '@Contexts/Distribution/Application/Commands/PauseConnection/PauseConnectionCommandHandler';
import { ReceiveChannelUpdateCommandEvent } from '@Contexts/Distribution/Application/Commands/ReceiveChannelUpdate/ReceiveChannelUpdateCommandEvent';
import { ReceiveChannelUpdateCommandHandler } from '@Contexts/Distribution/Application/Commands/ReceiveChannelUpdate/ReceiveChannelUpdateCommandHandler';
import { ResumeConnectionCommandEvent } from '@Contexts/Distribution/Application/Commands/ResumeConnection/ResumeConnectionCommandEvent';
import { ResumeConnectionCommandHandler } from '@Contexts/Distribution/Application/Commands/ResumeConnection/ResumeConnectionCommandHandler';
import { BookingAcceptedIntegrationEventHandler } from '@Contexts/Distribution/Application/Events/BookingAcceptedIntegrationEventHandler';
import { BookingCancelledIntegrationEventHandler } from '@Contexts/Distribution/Application/Events/BookingCancelledIntegrationEventHandler';
import { BookingConfirmedIntegrationEventHandler } from '@Contexts/Distribution/Application/Events/BookingConfirmedIntegrationEventHandler';
import { BookingDatesChangedIntegrationEventHandler } from '@Contexts/Distribution/Application/Events/BookingDatesChangedIntegrationEventHandler';
import { BookingLapsedIntegrationEventHandler } from '@Contexts/Distribution/Application/Events/BookingLapsedIntegrationEventHandler';
import { ChannelAvailabilityReceivedHandler } from '@Contexts/Distribution/Application/Events/ChannelAvailabilityReceivedHandler';
import { ChannelRatesReceivedHandler } from '@Contexts/Distribution/Application/Events/ChannelRatesReceivedHandler';
import { ChannelRestrictionsReceivedHandler } from '@Contexts/Distribution/Application/Events/ChannelRestrictionsReceivedHandler';
import { TellingGivenUpHandler } from '@Contexts/Distribution/Application/Events/TellingGivenUpHandler';
import { EstablishmentDisconnectedHandler } from '@Contexts/Distribution/Application/Events/EstablishmentDisconnectedHandler';
import { IChannelManager } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { IChannelUpdates } from '@Contexts/Distribution/Application/Ports/IChannelUpdates';
import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { IRoomTypes } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { GetChannelActivityQueryHandler } from '@Contexts/Distribution/Application/Queries/GetChannelActivity/GetChannelActivityQueryHandler';
import { GetChannelConnectionQueryHandler } from '@Contexts/Distribution/Application/Queries/GetChannelConnection/GetChannelConnectionQueryHandler';
import {
  ChannelAvailabilityReceivedEvent,
  ChannelRatesReceivedEvent,
  ChannelRestrictionsReceivedEvent,
  EstablishmentDisconnectedEvent,
  TellingGivenUpEvent,
} from '@Contexts/Distribution/Domain/Connection/ConnectionEvents';
import { PostgresConnectionQueries } from '@Contexts/Distribution/Infrastructure/PostgresConnectionQueries';
import { PostgresConnections } from '@Contexts/Distribution/Infrastructure/PostgresConnections';
import { PostgresTellingFailures } from '@Contexts/Distribution/Infrastructure/PostgresTellingFailures';
import { RandomHotelCodes } from '@Contexts/Distribution/Infrastructure/RandomHotelCodes';

/**
 * Distribution (ADR 151, the hotel-distribution storm): the connection between an establishment and the channel manager it already uses,
 * wired to the database. `actors` answers, from Accounts, who owns, manages or views an organisation (EstablishmentActors); `roomTypes`
 * answers, from Hotels, an establishment's room types and the type of a unit (RoomTypes); `updates` reads the channel manager's webhook
 * (its signature and its format) at the transport, and names the channel a connection is made to; `channelManager` is told each
 * reservation; `clock` is Akoste's one now. The policies say what is received, and a disconnection, to Hotels; the reactions to
 * Booking's facts tell each booking of a connected unit back. `updates` is exposed for the webhook's route.
 */
export function distributionWiring(
  database: PostgresDatabase,
  actors: IEstablishmentActors,
  roomTypes: IRoomTypes,
  updates: IChannelUpdates,
  channelManager: IChannelManager,
  clock: Clock,
) {
  const connections = new PostgresConnections(database);
  const queries = new PostgresConnectionQueries(database);
  const failures = new PostgresTellingFailures(database);
  const hotelCodes = new RandomHotelCodes();

  const module = new Module({
    name: 'Distribution',
    commands: [
      {
        event: ConnectEstablishmentCommandEvent,
        handlers: [
          new ConnectEstablishmentCommandHandler(connections, roomTypes, actors, hotelCodes, updates.channel, clock),
        ],
      },
      {
        event: MapRoomTypesCommandEvent,
        handlers: [new MapRoomTypesCommandHandler(connections, roomTypes, actors, clock)],
      },
      { event: PauseConnectionCommandEvent, handlers: [new PauseConnectionCommandHandler(connections, actors, clock)] },
      {
        event: ResumeConnectionCommandEvent,
        handlers: [new ResumeConnectionCommandHandler(connections, actors, clock)],
      },
      {
        event: DisconnectEstablishmentCommandEvent,
        handlers: [new DisconnectEstablishmentCommandHandler(connections, actors, clock)],
      },
      {
        event: ReceiveChannelUpdateCommandEvent,
        handlers: [new ReceiveChannelUpdateCommandHandler(connections, clock, roomTypes)],
      },
    ],
    queries: [
      new GetChannelConnectionQueryHandler(queries, actors, clock),
      new GetChannelActivityQueryHandler(queries, actors, failures),
    ],
    domainEvents: [
      { event: ChannelAvailabilityReceivedEvent, handlers: [new ChannelAvailabilityReceivedHandler()] },
      { event: ChannelRatesReceivedEvent, handlers: [new ChannelRatesReceivedHandler()] },
      { event: ChannelRestrictionsReceivedEvent, handlers: [new ChannelRestrictionsReceivedHandler()] },
      { event: EstablishmentDisconnectedEvent, handlers: [new EstablishmentDisconnectedHandler()] },
      { event: TellingGivenUpEvent, handlers: [new TellingGivenUpHandler()] },
    ],
    integrationEvents: [
      {
        event: BookingConfirmedIntegrationEvent,
        handlers: [
          new BookingConfirmedIntegrationEventHandler(connections, roomTypes, channelManager, failures, clock),
        ],
      },
      {
        event: BookingAcceptedIntegrationEvent,
        handlers: [new BookingAcceptedIntegrationEventHandler(connections, roomTypes, channelManager, failures, clock)],
      },
      {
        event: BookingDatesChangedIntegrationEvent,
        handlers: [new BookingDatesChangedIntegrationEventHandler(connections, channelManager, failures, clock)],
      },
      {
        event: BookingCancelledIntegrationEvent,
        handlers: [new BookingCancelledIntegrationEventHandler(connections, channelManager, failures, clock)],
      },
      {
        event: BookingLapsedIntegrationEvent,
        handlers: [new BookingLapsedIntegrationEventHandler(connections, channelManager, failures, clock)],
      },
    ],
  });

  return { module, updates };
}
