import { Module } from '@Architecture/Application';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { ArchiveListingCommandEvent } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandEvent';
import { ArchiveListingCommandHandler } from '@Contexts/Listings/Application/Commands/ArchiveListing/ArchiveListingCommandHandler';
import { DescribeListingCommandEvent } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandEvent';
import { DescribeListingCommandHandler } from '@Contexts/Listings/Application/Commands/DescribeListing/DescribeListingCommandHandler';
import { DraftListingCommandEvent } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandEvent';
import { DraftListingCommandHandler } from '@Contexts/Listings/Application/Commands/DraftListing/DraftListingCommandHandler';
import { PublishListingCommandEvent } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandEvent';
import { PublishListingCommandHandler } from '@Contexts/Listings/Application/Commands/PublishListing/PublishListingCommandHandler';
import { SuspendListingCommandEvent } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandEvent';
import { SuspendListingCommandHandler } from '@Contexts/Listings/Application/Commands/SuspendListing/SuspendListingCommandHandler';
import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';
import { GetListingQueryHandler } from '@Contexts/Listings/Application/Queries/GetListing/GetListingQueryHandler';
import { GetMyListingsQueryHandler } from '@Contexts/Listings/Application/Queries/GetMyListings/GetMyListingsQueryHandler';
import { SqliteListingQueries } from '@Contexts/Listings/Infrastructure/SqliteListingQueries';
import { SqliteListings } from '@Contexts/Listings/Infrastructure/SqliteListings';

/**
 * The Listings context, wired to the database the application keeps its state in. `hosts` answers whether
 * an account is a host: the composition root gives the adapter over Accounts' read model (ADR 3).
 */
export function listingsWiring(database: SqliteDatabase, hosts: IHosts): Module {
  const listings = new SqliteListings(database);
  const listingQueries = new SqliteListingQueries(database);

  return new Module({
    name: 'Listings',
    commands: [
      { event: DraftListingCommandEvent, handlers: [new DraftListingCommandHandler(listings, hosts)] },
      { event: DescribeListingCommandEvent, handlers: [new DescribeListingCommandHandler(listings)] },
      { event: PublishListingCommandEvent, handlers: [new PublishListingCommandHandler(listings)] },
      { event: SuspendListingCommandEvent, handlers: [new SuspendListingCommandHandler(listings)] },
      { event: ArchiveListingCommandEvent, handlers: [new ArchiveListingCommandHandler(listings)] },
    ],
    queries: [new GetListingQueryHandler(listingQueries), new GetMyListingsQueryHandler(listingQueries)],
  });
}
