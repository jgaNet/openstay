import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { Allotment } from '@Contexts/Hotels/Domain/Allotment/Allotment';
import { AllotmentSnapshot } from '@Contexts/Hotels/Domain/Allotment/DTOs';
import { IAllotmentRepository } from '@Contexts/Hotels/Domain/Allotment/Ports/IAllotmentRepository';
import { EstablishmentSnapshot } from '@Contexts/Hotels/Domain/Establishment/DTOs';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';
import { RoomTypeSnapshot } from '@Contexts/Hotels/Domain/RoomType/DTOs';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';
import { RoomType } from '@Contexts/Hotels/Domain/RoomType/RoomType';

/**
 * The repositories of Hotels in memory, for the handlers' specs: each keeps snapshots, refuses a save at a version that is not the
 * stored one with a ConcurrencyConflict and stores version + 1, as the PostgreSQL adapters do (CONC-OPTIMISTIC).
 */
abstract class InMemorySnapshots<S extends { id: string; version: number }> {
  readonly kept = new Map<string, S>();

  protected store(snapshot: S): IResult<undefined> {
    const stored = this.kept.get(snapshot.id);
    if ((stored?.version ?? 0) !== snapshot.version) {
      return Result.fail(new ConcurrencyConflictException('Hotels', 'Changed since it was read', { id: snapshot.id }));
    }
    this.kept.set(snapshot.id, structuredClone({ ...snapshot, version: snapshot.version + 1 }));
    return Result.ok(undefined);
  }

  protected read(id: string): S | null {
    const stored = this.kept.get(id);
    return stored ? structuredClone(stored) : null;
  }
}

export class InMemoryEstablishments
  extends InMemorySnapshots<EstablishmentSnapshot>
  implements IEstablishmentRepository
{
  async findById(id: string): Promise<Establishment | null> {
    const snapshot = this.read(id);
    return snapshot ? Establishment.fromSnapshot(snapshot) : null;
  }

  async save(establishment: Establishment): Promise<IResult<undefined>> {
    return this.store(establishment.toSnapshot());
  }
}

export class InMemoryRoomTypes extends InMemorySnapshots<RoomTypeSnapshot> implements IRoomTypeRepository {
  async findById(id: string): Promise<RoomType | null> {
    const snapshot = this.read(id);
    return snapshot ? RoomType.fromSnapshot(snapshot) : null;
  }

  async findByUnit(listingId: string): Promise<RoomType | null> {
    const found = [...this.kept.values()].find(each => each.unitIds.includes(listingId));
    return found ? this.findById(found.id) : null;
  }

  async unitIdsOfEstablishment(establishmentId: string): Promise<string[]> {
    return [...this.kept.values()]
      .filter(each => each.establishmentId === establishmentId)
      .flatMap(each => each.unitIds);
  }

  async findByEstablishment(establishmentId: string): Promise<RoomType[]> {
    return [...this.kept.values()]
      .filter(each => each.establishmentId === establishmentId)
      .map(each => RoomType.fromSnapshot(this.read(each.id) as RoomTypeSnapshot));
  }

  async save(roomType: RoomType): Promise<IResult<undefined>> {
    return this.store(roomType.toSnapshot());
  }
}

export class InMemoryAllotments extends InMemorySnapshots<AllotmentSnapshot> implements IAllotmentRepository {
  async findById(id: string): Promise<Allotment | null> {
    const snapshot = this.read(id);
    return snapshot ? Allotment.fromSnapshot(snapshot) : null;
  }

  async save(allotment: Allotment): Promise<IResult<undefined>> {
    return this.store(allotment.toSnapshot());
  }
}
