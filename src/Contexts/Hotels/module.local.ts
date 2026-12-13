import { Module } from '@Architecture/Application';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Clock } from '@SharedKernel/Application/Clock';
import {
  ChannelAvailabilityReceivedIntegrationEvent,
  ChannelRatesReceivedIntegrationEvent,
  ChannelRestrictionsReceivedIntegrationEvent,
  EstablishmentDisconnectedIntegrationEvent,
} from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { AddRoomTypeCommandEvent } from '@Contexts/Hotels/Application/Commands/AddRoomType/AddRoomTypeCommandEvent';
import { AddRoomTypeCommandHandler } from '@Contexts/Hotels/Application/Commands/AddRoomType/AddRoomTypeCommandHandler';
import { AddUnitsCommandEvent } from '@Contexts/Hotels/Application/Commands/AddUnits/AddUnitsCommandEvent';
import { AddUnitsCommandHandler } from '@Contexts/Hotels/Application/Commands/AddUnits/AddUnitsCommandHandler';
import { AllotRoomsCommandEvent } from '@Contexts/Hotels/Application/Commands/AllotRooms/AllotRoomsCommandEvent';
import { AllotRoomsCommandHandler } from '@Contexts/Hotels/Application/Commands/AllotRooms/AllotRoomsCommandHandler';
import { AttachUnitCommandEvent } from '@Contexts/Hotels/Application/Commands/AttachUnit/AttachUnitCommandEvent';
import { AttachUnitCommandHandler } from '@Contexts/Hotels/Application/Commands/AttachUnit/AttachUnitCommandHandler';
import { BlockUnitsCommandEvent } from '@Contexts/Hotels/Application/Commands/BlockUnits/BlockUnitsCommandEvent';
import { BlockUnitsCommandHandler } from '@Contexts/Hotels/Application/Commands/BlockUnits/BlockUnitsCommandHandler';
import { DescribeEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/DescribeEstablishment/DescribeEstablishmentCommandEvent';
import { DescribeEstablishmentCommandHandler } from '@Contexts/Hotels/Application/Commands/DescribeEstablishment/DescribeEstablishmentCommandHandler';
import { DescribeRoomTypeCommandEvent } from '@Contexts/Hotels/Application/Commands/DescribeRoomType/DescribeRoomTypeCommandEvent';
import { DescribeRoomTypeCommandHandler } from '@Contexts/Hotels/Application/Commands/DescribeRoomType/DescribeRoomTypeCommandHandler';
import { DetachUnitCommandEvent } from '@Contexts/Hotels/Application/Commands/DetachUnit/DetachUnitCommandEvent';
import { DetachUnitCommandHandler } from '@Contexts/Hotels/Application/Commands/DetachUnit/DetachUnitCommandHandler';
import { LocateEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/LocateEstablishment/LocateEstablishmentCommandEvent';
import { LocateEstablishmentCommandHandler } from '@Contexts/Hotels/Application/Commands/LocateEstablishment/LocateEstablishmentCommandHandler';
import { OpenEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/OpenEstablishment/OpenEstablishmentCommandEvent';
import { OpenEstablishmentCommandHandler } from '@Contexts/Hotels/Application/Commands/OpenEstablishment/OpenEstablishmentCommandHandler';
import { PublishEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/PublishEstablishment/PublishEstablishmentCommandEvent';
import { PublishEstablishmentCommandHandler } from '@Contexts/Hotels/Application/Commands/PublishEstablishment/PublishEstablishmentCommandHandler';
import { SetRoomTypePriceCommandEvent } from '@Contexts/Hotels/Application/Commands/SetRoomTypePrice/SetRoomTypePriceCommandEvent';
import { SetRoomTypePriceCommandHandler } from '@Contexts/Hotels/Application/Commands/SetRoomTypePrice/SetRoomTypePriceCommandHandler';
import { TranslateEstablishmentCommandEvent } from '@Contexts/Hotels/Application/Commands/TranslateEstablishment/TranslateEstablishmentCommandEvent';
import { TranslateEstablishmentCommandHandler } from '@Contexts/Hotels/Application/Commands/TranslateEstablishment/TranslateEstablishmentCommandHandler';
import { TranslateRoomTypeCommandEvent } from '@Contexts/Hotels/Application/Commands/TranslateRoomType/TranslateRoomTypeCommandEvent';
import { TranslateRoomTypeCommandHandler } from '@Contexts/Hotels/Application/Commands/TranslateRoomType/TranslateRoomTypeCommandHandler';
import { ChannelAvailabilityReceivedIntegrationEventHandler } from '@Contexts/Hotels/Application/Events/ChannelAvailabilityReceivedIntegrationEventHandler';
import { ChannelRatesReceivedIntegrationEventHandler } from '@Contexts/Hotels/Application/Events/ChannelRatesReceivedIntegrationEventHandler';
import { ChannelRestrictionsReceivedIntegrationEventHandler } from '@Contexts/Hotels/Application/Events/ChannelRestrictionsReceivedIntegrationEventHandler';
import { EstablishmentDisconnectedIntegrationEventHandler } from '@Contexts/Hotels/Application/Events/EstablishmentDisconnectedIntegrationEventHandler';
import { RoomTypeRatesSetHandler } from '@Contexts/Hotels/Application/Events/RoomTypeRatesSetHandler';
import { RoomTypeRestrictionsSetHandler } from '@Contexts/Hotels/Application/Events/RoomTypeRestrictionsSetHandler';
import { UnitsClosedByChannelHandler } from '@Contexts/Hotels/Application/Events/UnitsClosedByChannelHandler';
import { UnitsOpenedByChannelHandler } from '@Contexts/Hotels/Application/Events/UnitsOpenedByChannelHandler';
import { EstablishmentLocatedHandler } from '@Contexts/Hotels/Application/Events/EstablishmentLocatedHandler';
import { RoomTypeDescribedHandler } from '@Contexts/Hotels/Application/Events/RoomTypeDescribedHandler';
import { RoomTypeTranslatedHandler } from '@Contexts/Hotels/Application/Events/RoomTypeTranslatedHandler';
import { RoomTypePriceSetHandler } from '@Contexts/Hotels/Application/Events/RoomTypePriceSetHandler';
import { UnitAttachedHandler } from '@Contexts/Hotels/Application/Events/UnitAttachedHandler';
import { UnitDetachedHandler } from '@Contexts/Hotels/Application/Events/UnitDetachedHandler';
import { UnitsAddedHandler } from '@Contexts/Hotels/Application/Events/UnitsAddedHandler';
import { UnitsBlockedHandler } from '@Contexts/Hotels/Application/Events/UnitsBlockedHandler';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IExampleHosts } from '@Contexts/Hotels/Application/Ports/IExampleHosts';
import { IUnitListings } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { GetAllotmentQueryHandler } from '@Contexts/Hotels/Application/Queries/GetAllotment/GetAllotmentQueryHandler';
import { GetEstablishmentQueryHandler } from '@Contexts/Hotels/Application/Queries/GetEstablishment/GetEstablishmentQueryHandler';
import { GetMyEstablishmentsQueryHandler } from '@Contexts/Hotels/Application/Queries/GetMyEstablishments/GetMyEstablishmentsQueryHandler';
import { GetRoomTypeQueryHandler } from '@Contexts/Hotels/Application/Queries/GetRoomType/GetRoomTypeQueryHandler';
import { GetRoomTypeOccupancyQueryHandler } from '@Contexts/Hotels/Application/Queries/GetRoomTypeOccupancy/GetRoomTypeOccupancyQueryHandler';
import { GetEstablishmentIndexQueryHandler } from '@Contexts/Hotels/Application/Queries/GetEstablishmentIndex/GetEstablishmentIndexQueryHandler';
import { SearchRoomTypesQueryHandler } from '@Contexts/Hotels/Application/Queries/SearchRoomTypes/SearchRoomTypesQueryHandler';
import { EstablishmentLocatedEvent } from '@Contexts/Hotels/Domain/Establishment/EstablishmentEvents';
import {
  RoomTypeDescribedEvent,
  RoomTypeTranslatedEvent,
  RoomTypePriceSetEvent,
  RoomTypeRatesSetEvent,
  RoomTypeRestrictionsSetEvent,
  UnitAttachedEvent,
  UnitsClosedByChannelEvent,
  UnitsOpenedByChannelEvent,
  UnitDetachedEvent,
  UnitsAddedEvent,
  UnitsBlockedEvent,
} from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';
import { PostgresAllotmentQueries } from '@Contexts/Hotels/Infrastructure/PostgresAllotmentQueries';
import { PostgresAllotments } from '@Contexts/Hotels/Infrastructure/PostgresAllotments';
import { PostgresEstablishmentQueries } from '@Contexts/Hotels/Infrastructure/PostgresEstablishmentQueries';
import { PostgresEstablishments } from '@Contexts/Hotels/Infrastructure/PostgresEstablishments';
import { PostgresRoomTypes } from '@Contexts/Hotels/Infrastructure/PostgresRoomTypes';

/**
 * The Hotels context (ADR 109, the hotels storm), wired to the database. `actors` answers, from Accounts, who owns, manages or views an
 * organisation and whether its owner declared its trader information (EstablishmentActors); `listings` answers, from Listings, a unit's
 * listing and the countries a listing may be in (UnitListings); `nights` answers, from Booking's calendars, what each night of a unit
 * is (UnitNights); `clock` is Port Ouvert's one now; `examples` answers, from Accounts, which hosts are examples (ExampleHosts). The policies say the units added, attached and detached, a type described and an
 * establishment placed on the map to Listings, a type's price to Pricing and the units blocked to Booking, each as an integration event
 * published through the outbox.
 */
export function hotelsWiring(
  database: PostgresDatabase,
  actors: IEstablishmentActors,
  listings: IUnitListings,
  nights: IUnitNights,
  clock: Clock,
  examples: IExampleHosts,
) {
  const establishments = new PostgresEstablishments(database);
  const roomTypes = new PostgresRoomTypes(database);
  const allotments = new PostgresAllotments(database);
  const queries = new PostgresEstablishmentQueries(database);
  const allotmentQueries = new PostgresAllotmentQueries(database);

  const module = new Module({
    name: 'Hotels',
    commands: [
      {
        event: OpenEstablishmentCommandEvent,
        handlers: [new OpenEstablishmentCommandHandler(establishments, actors, listings, clock)],
      },
      {
        event: DescribeEstablishmentCommandEvent,
        handlers: [new DescribeEstablishmentCommandHandler(establishments, actors, clock)],
      },
      {
        event: LocateEstablishmentCommandEvent,
        handlers: [new LocateEstablishmentCommandHandler(establishments, roomTypes, actors, clock)],
      },
      {
        event: PublishEstablishmentCommandEvent,
        handlers: [new PublishEstablishmentCommandHandler(establishments, actors, clock)],
      },
      {
        event: AddRoomTypeCommandEvent,
        handlers: [new AddRoomTypeCommandHandler(establishments, roomTypes, actors, clock)],
      },
      { event: DescribeRoomTypeCommandEvent, handlers: [new DescribeRoomTypeCommandHandler(roomTypes, actors, clock)] },
      {
        event: TranslateRoomTypeCommandEvent,
        handlers: [new TranslateRoomTypeCommandHandler(roomTypes, actors, clock)],
      },
      {
        event: TranslateEstablishmentCommandEvent,
        handlers: [new TranslateEstablishmentCommandHandler(establishments, actors, clock)],
      },
      { event: SetRoomTypePriceCommandEvent, handlers: [new SetRoomTypePriceCommandHandler(roomTypes, actors, clock)] },
      { event: AddUnitsCommandEvent, handlers: [new AddUnitsCommandHandler(roomTypes, establishments, actors, clock)] },
      {
        event: AttachUnitCommandEvent,
        handlers: [new AttachUnitCommandHandler(roomTypes, establishments, listings, actors, clock)],
      },
      { event: DetachUnitCommandEvent, handlers: [new DetachUnitCommandHandler(roomTypes, actors, clock)] },
      { event: BlockUnitsCommandEvent, handlers: [new BlockUnitsCommandHandler(roomTypes, nights, actors, clock)] },
      {
        event: AllotRoomsCommandEvent,
        handlers: [new AllotRoomsCommandHandler(allotments, roomTypes, establishments, listings, nights, clock)],
      },
    ],
    queries: [
      new SearchRoomTypesQueryHandler(queries, listings, nights, clock),
      new GetEstablishmentIndexQueryHandler(queries, listings, examples),
      new GetEstablishmentQueryHandler(queries, actors),
      new GetRoomTypeQueryHandler(queries, actors),
      new GetMyEstablishmentsQueryHandler(queries, actors),
      new GetRoomTypeOccupancyQueryHandler(queries, actors, nights, clock),
      new GetAllotmentQueryHandler(allotmentQueries),
    ],
    domainEvents: [
      { event: EstablishmentLocatedEvent, handlers: [new EstablishmentLocatedHandler()] },
      { event: UnitsAddedEvent, handlers: [new UnitsAddedHandler()] },
      { event: UnitAttachedEvent, handlers: [new UnitAttachedHandler()] },
      { event: UnitDetachedEvent, handlers: [new UnitDetachedHandler()] },
      { event: RoomTypeDescribedEvent, handlers: [new RoomTypeDescribedHandler()] },
      { event: RoomTypeTranslatedEvent, handlers: [new RoomTypeTranslatedHandler()] },
      { event: RoomTypePriceSetEvent, handlers: [new RoomTypePriceSetHandler()] },
      { event: UnitsBlockedEvent, handlers: [new UnitsBlockedHandler()] },
      { event: UnitsClosedByChannelEvent, handlers: [new UnitsClosedByChannelHandler()] },
      { event: UnitsOpenedByChannelEvent, handlers: [new UnitsOpenedByChannelHandler()] },
      { event: RoomTypeRatesSetEvent, handlers: [new RoomTypeRatesSetHandler()] },
      { event: RoomTypeRestrictionsSetEvent, handlers: [new RoomTypeRestrictionsSetHandler()] },
    ],
    // What a channel manager says of a room type's nights, and a disconnection, as Distribution says them (ADR 151).
    integrationEvents: [
      {
        event: ChannelAvailabilityReceivedIntegrationEvent,
        handlers: [new ChannelAvailabilityReceivedIntegrationEventHandler(roomTypes, nights, clock)],
      },
      {
        event: ChannelRatesReceivedIntegrationEvent,
        handlers: [new ChannelRatesReceivedIntegrationEventHandler(roomTypes, clock)],
      },
      {
        event: ChannelRestrictionsReceivedIntegrationEvent,
        handlers: [new ChannelRestrictionsReceivedIntegrationEventHandler(roomTypes, clock)],
      },
      {
        event: EstablishmentDisconnectedIntegrationEvent,
        handlers: [new EstablishmentDisconnectedIntegrationEventHandler(roomTypes, clock)],
      },
    ],
  });

  return { module };
}
