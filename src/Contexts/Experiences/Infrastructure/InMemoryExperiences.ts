import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';

import { ExperienceSnapshot } from '@Contexts/Experiences/Domain/Experience/DTOs';
import { Experience } from '@Contexts/Experiences/Domain/Experience/Experience';
import { IExperienceRepository } from '@Contexts/Experiences/Domain/Experience/Ports/IExperienceRepository';

/**
 * The experiences in memory, for the handlers' specs: it keeps snapshots, refuses a save at a version that is not the stored one with
 * a ConcurrencyConflict and stores version + 1, as the PostgreSQL adapter does (CONC-OPTIMISTIC).
 */
export class InMemoryExperiences implements IExperienceRepository {
  readonly kept = new Map<string, ExperienceSnapshot>();

  async findById(id: string): Promise<Experience | null> {
    const stored = this.kept.get(id);
    return stored ? Experience.fromSnapshot(structuredClone(stored)) : null;
  }

  async findOwnBy(accountId: string): Promise<Experience[]> {
    return [...this.kept.values()]
      .filter(each => each.accountId === accountId && each.organisationId === null)
      .map(each => Experience.fromSnapshot(structuredClone(each)));
  }

  async save(experience: Experience): Promise<IResult<undefined>> {
    const snapshot = experience.toSnapshot();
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
