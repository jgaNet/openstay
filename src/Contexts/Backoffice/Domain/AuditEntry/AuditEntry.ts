import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { AuditEntryRecordedEvent } from './AuditEntryEvents';
import { InvalidAuditEntry } from './AuditEntryExceptions';
import { AuditEntryInput, AuditEntrySnapshot } from './DTOs';

/**
 * One administrator decision, written down (ADR 70). It is created once, with the decision, and nothing changes it afterwards: it has
 * no behaviour that changes its fields and no removal. Its id is born here, when the entry is written.
 */
export class AuditEntry extends AggregateRoot {
  readonly #adminId: string;
  readonly #action: string;
  readonly #subjectId: string;
  readonly #note: string | null;
  readonly #at: string;

  private constructor(id: Id, input: AuditEntryInput) {
    super(id, 0);
    this.#adminId = input.adminId;
    this.#action = input.action;
    this.#subjectId = input.subjectId;
    this.#note = input.note;
    this.#at = input.at;
  }

  /** Writes the entry of a decision that was taken, and records that it was written. */
  static create(input: AuditEntryInput): IResult<AuditEntry> {
    if (!input.adminId) return Result.fail(new InvalidAuditEntry('adminId'));
    if (!input.action) return Result.fail(new InvalidAuditEntry('action'));
    if (!input.subjectId) return Result.fail(new InvalidAuditEntry('subjectId'));
    const at = Date.parse(input.at);
    if (Number.isNaN(at)) return Result.fail(new InvalidAuditEntry('at'));

    const entry = new AuditEntry(Id.generate(), { ...input, at: new Date(at).toISOString() });
    entry.record(
      AuditEntryRecordedEvent.set({ entryId: entry._id.value, action: input.action, subjectId: input.subjectId }),
    );
    return Result.ok(entry);
  }

  /** Rebuilds an entry from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: AuditEntrySnapshot): AuditEntry {
    const { id, ...input } = snapshot;
    return new AuditEntry(new Id(id), input);
  }

  toSnapshot(): AuditEntrySnapshot {
    return {
      id: this._id.value,
      at: this.#at,
      adminId: this.#adminId,
      action: this.#action,
      subjectId: this.#subjectId,
      note: this.#note,
    };
  }
}
