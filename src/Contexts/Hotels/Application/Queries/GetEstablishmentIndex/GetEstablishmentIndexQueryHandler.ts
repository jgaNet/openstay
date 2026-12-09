import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IExampleHosts } from '@Contexts/Hotels/Application/Ports/IExampleHosts';
import { IUnitListings } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { IEstablishmentQueries } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentQueries';

/** The query takes nothing: the index is the same for everyone. */
export type GetEstablishmentIndexQuery = Record<string, never>;

/** An establishment the search of room types can show, as the index answers it; its page reads the rest from GET /establishments/{id}. */
export interface EstablishmentIndexEntry {
  id: string;
  name: string;
  city: string;
  country: string;
  /** Its room types that have a published unit, in the order the search states. */
  roomTypeIds: string[];
}

/**
 * Every published establishment that has a room type the search could show, wherever it is (the indexable-pages storm, ADR 136): a
 * type of the search's own place query with at least one unit whose listing is published, as UnitListings says it, and whose host is
 * not an example (ExampleHosts): an example shows what a hotel looks like and cannot be booked, so it has no page. Its nights are not
 * read: a page says the establishment exists, a quote says whether it is free. Anyone reads it: the job that writes the site's pages does.
 */
export class GetEstablishmentIndexQueryHandler extends QueryHandler<
  IEstablishmentQueries,
  GetEstablishmentIndexQuery,
  IResult<EstablishmentIndexEntry[]>
> {
  constructor(
    queries: IEstablishmentQueries,
    private readonly listings: IUnitListings,
    private readonly examples: IExampleHosts,
  ) {
    super(queries);
  }

  async execute(_: GetEstablishmentIndexQuery, __: ExecutionContext): Promise<IResult<EstablishmentIndexEntry[]>> {
    const entries = new Map<string, EstablishmentIndexEntry>();
    for (const type of await this.queries.findPublishedRoomTypes({ city: null, area: null }, 1)) {
      const published = (await this.listings.findMany(type.unitIds)).filter(unit => unit.status === 'published');
      const examples = await this.examples.exampleAmong(published.map(unit => unit.hostId));
      if (!published.some(unit => !examples.has(unit.hostId))) continue;
      const entry = entries.get(type.establishmentId) ?? {
        id: type.establishmentId,
        name: type.establishmentName,
        city: type.city,
        country: type.country,
        roomTypeIds: [],
      };
      entry.roomTypeIds.push(type.id);
      entries.set(type.establishmentId, entry);
    }
    return Result.ok([...entries.values()]);
  }
}
