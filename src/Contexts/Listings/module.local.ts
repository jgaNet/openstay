import { Module } from '@Architecture/Application';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { accountQueries } from '@Contexts/Accounts/module.local';

import {
  ArchiveListingCommandEvent,
  ArchiveListingCommandHandler,
  DeclareTouristTaxCommandEvent,
  DeclareTouristTaxCommandHandler,
  DescribeListingCommandEvent,
  DescribeListingCommandHandler,
  DraftListingCommandEvent,
  DraftListingCommandHandler,
  PublishListingCommandEvent,
  PublishListingCommandHandler,
  SetBookingModeCommandEvent,
  SetBookingModeCommandHandler,
  SetStayLimitsCommandEvent,
  SetStayLimitsCommandHandler,
  SuspendListingCommandEvent,
  SuspendListingCommandHandler,
} from '@Contexts/Listings/Application/Commands';
import { GetListingQueryHandler, GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries';
import { SqliteListingRepository } from '@Contexts/Listings/Infrastructure/SqliteListingRepository';
import { SqliteListingQueries } from '@Contexts/Listings/Infrastructure/SqliteListingQueries';
import { AccountsHosts } from '@Contexts/Listings/Infrastructure/AccountsHosts';

// The listings are kept in the application's SQLite file (ADR 2); who is a host, Accounts says (ADR 3).
const database = SqliteDataSource.open(process.env.DATABASE_PATH || ':memory:');
const listings = new SqliteListingRepository(database);
const queries = new SqliteListingQueries(database);
/** Listings' read model, the instance its own queries read; Booking adapts it to its ListingTerms port (ADR 4). */
export const listingQueries = queries;
const hosts = new AccountsHosts(accountQueries);

export const localListingsModule = new Module({
  name: 'Listings',
  commands: [
    { event: DraftListingCommandEvent, handlers: [new DraftListingCommandHandler(listings, hosts)] },
    { event: DescribeListingCommandEvent, handlers: [new DescribeListingCommandHandler(listings)] },
    { event: PublishListingCommandEvent, handlers: [new PublishListingCommandHandler(listings)] },
    { event: SuspendListingCommandEvent, handlers: [new SuspendListingCommandHandler(listings)] },
    { event: ArchiveListingCommandEvent, handlers: [new ArchiveListingCommandHandler(listings)] },
    { event: SetStayLimitsCommandEvent, handlers: [new SetStayLimitsCommandHandler(listings)] },
    { event: DeclareTouristTaxCommandEvent, handlers: [new DeclareTouristTaxCommandHandler(listings)] },
    { event: SetBookingModeCommandEvent, handlers: [new SetBookingModeCommandHandler(listings)] },
  ],
  queries: [new GetListingQueryHandler(queries), new GetMyListingsQueryHandler(queries)],
});
