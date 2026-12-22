import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { JourneySnapshot } from '@Contexts/Journeys/Domain/Journey/DTOs';
import { Journey } from '@Contexts/Journeys/Domain/Journey/Journey';
import { IJourneyQueries } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyQueries';
import { IJourneyRepository } from '@Contexts/Journeys/Domain/Journey/Ports/IJourneyRepository';
import { JourneyView } from '@Contexts/Journeys/Domain/Journey/ReadModels';

const viewOf = ({
  id,
  kind,
  revision,
  status,
  constraints,
  listingId,
  quote,
  startedAt,
  changedAt,
}: JourneySnapshot): JourneyView => ({
  id,
  kind,
  revision,
  status,
  constraints,
  listingId,
  quote,
  startedAt,
  changedAt,
});

/**
 * The journeys in memory, for the handlers' specs: they keep snapshots, refuse a save at a version that is not the stored one with a
 * ConcurrencyConflict and store version + 1, and are read as the PostgreSQL adapters read them (CONC-OPTIMISTIC).
 */
export class InMemoryJourneys implements IJourneyRepository, IJourneyQueries {
  readonly kept = new Map<string, JourneySnapshot>();

  async findById(id: string): Promise<Journey | null> {
    const stored = this.kept.get(id);
    return stored ? Journey.fromSnapshot(structuredClone(stored)) : null;
  }

  async save(journey: Journey): Promise<IResult<undefined>> {
    const snapshot = journey.toSnapshot();
    if ((this.kept.get(snapshot.id)?.version ?? 0) !== snapshot.version) {
      return Result.fail(
        new ConcurrencyConflictException('Journeys', 'The journey changed since it was read', {
          journeyId: snapshot.id,
        }),
      );
    }
    this.kept.set(snapshot.id, structuredClone({ ...snapshot, version: snapshot.version + 1 }));
    return Result.ok(undefined);
  }

  async findOwned(id: string, ownerId: string): Promise<JourneyView | null> {
    const stored = this.kept.get(id);
    return stored && stored.ownerId === ownerId ? viewOf(structuredClone(stored)) : null;
  }

  async listByOwner(ownerId: string): Promise<JourneyView[]> {
    return [...this.kept.values()]
      .map((each, order) => ({ each, order }))
      .filter(({ each }) => each.ownerId === ownerId)
      .sort((a, b) => b.each.changedAt.localeCompare(a.each.changedAt) || b.order - a.order)
      .map(({ each }) => viewOf(structuredClone(each)));
  }
}
