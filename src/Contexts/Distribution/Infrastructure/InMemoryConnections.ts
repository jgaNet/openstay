import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { Connection } from '@Contexts/Distribution/Domain/Connection/Connection';
import { ConnectionSnapshot } from '@Contexts/Distribution/Domain/Connection/DTOs';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';
import { PropertyAlreadyConnected } from '@Contexts/Distribution/Domain/Connection/ConnectionExceptions';

/** The connections in memory, for the specs: kept as snapshots, saved at the version they were read at. */
export class InMemoryConnections implements IConnectionRepository {
  readonly kept = new Map<string, ConnectionSnapshot>();

  async findById(id: string): Promise<Connection | null> {
    const kept = this.kept.get(id);
    return kept ? Connection.fromSnapshot(kept) : null;
  }

  async findByEstablishment(establishmentId: string): Promise<Connection | null> {
    const kept = [...this.kept.values()].find(each => each.establishmentId === establishmentId);
    return kept ? Connection.fromSnapshot(kept) : null;
  }

  async findByProperty(channel: string, propertyId: string): Promise<Connection | null> {
    const all = [...this.kept.values()].filter(each => each.channel === channel && each.propertyId === propertyId);
    const kept = all.find(each => each.status !== 'disconnected') ?? all[0];
    return kept ? Connection.fromSnapshot(kept) : null;
  }

  async findByReservation(bookingId: string): Promise<Connection | null> {
    const kept = [...this.kept.values()].find(each => each.reservations.some(r => r.bookingId === bookingId));
    return kept ? Connection.fromSnapshot(kept) : null;
  }

  async save(connection: Connection): Promise<IResult<undefined>> {
    const snapshot = connection.toSnapshot();
    const stored = this.kept.get(snapshot.id);
    if ((stored?.version ?? 0) !== snapshot.version) {
      return Result.fail(new ConcurrencyConflictException('Distribution', 'The connection changed since it was read'));
    }
    // One live connection per property, as the store's index holds it (PostgresConnections).
    const taken = [...this.kept.values()].some(
      each =>
        each.id !== snapshot.id &&
        each.status !== 'disconnected' &&
        snapshot.status !== 'disconnected' &&
        each.channel === snapshot.channel &&
        each.propertyId === snapshot.propertyId,
    );
    if (taken) return Result.fail(new PropertyAlreadyConnected(snapshot.propertyId));
    this.kept.set(snapshot.id, { ...snapshot, version: snapshot.version + 1 });
    return Result.ok(undefined);
  }
}
