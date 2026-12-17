import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { ExperienceOccurrenceSnapshot } from '@Contexts/Experiences/Domain/ExperienceOccurrence/DTOs';
import { ExperienceOccurrence } from '@Contexts/Experiences/Domain/ExperienceOccurrence/ExperienceOccurrence';
import { IExperienceOccurrenceRepository } from '@Contexts/Experiences/Domain/ExperienceOccurrence/Ports/IExperienceOccurrenceRepository';

/**
 * The occurrences in memory, for the handlers' specs: it keeps snapshots, refuses a save at a version that is not the stored one with a
 * ConcurrencyConflict and stores version + 1, as the PostgreSQL adapter does (CONC-OPTIMISTIC).
 */
export class InMemoryExperienceOccurrences implements IExperienceOccurrenceRepository {
  readonly kept = new Map<string, ExperienceOccurrenceSnapshot>();

  async findById(id: string): Promise<ExperienceOccurrence | null> {
    const stored = this.kept.get(id);
    return stored ? ExperienceOccurrence.fromSnapshot(structuredClone(stored)) : null;
  }

  async save(occurrence: ExperienceOccurrence): Promise<IResult<undefined>> {
    const snapshot = occurrence.toSnapshot();
    const stored = this.kept.get(snapshot.id);
    if ((stored?.version ?? 0) !== snapshot.version) {
      return Result.fail(
        new ConcurrencyConflictException('Experiences', 'Changed since it was read', { id: snapshot.id }),
      );
    }
    this.kept.set(snapshot.id, structuredClone({ ...snapshot, version: snapshot.version + 1 }));
    return Result.ok(undefined);
  }
}
