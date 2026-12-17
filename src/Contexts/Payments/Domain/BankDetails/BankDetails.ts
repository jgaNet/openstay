import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { parseIban } from './Iban';
import { BankDetailsSetEvent } from './BankDetailsEvents';
import { InvalidHolder } from './BankDetailsExceptions';

/** The longest name of an account's holder, in characters (ADR 72). */
export const MAX_HOLDER = 100;

export interface BankDetailsSnapshot {
  id: string;
  hostId: string;
  iban: string;
  holder: string;
  /** When the IBAN took its current value, an ISO instant. */
  ibanChangedAt: string;
  version: number;
}

/**
 * The bank details a host is paid on directly, outside the provider (ADR 72): one per host. Setting them again replaces them, and the
 * instant the IBAN took its value moves only when the IBAN is another one: the same IBAN again, with a new holder or not, keeps it.
 */
export class BankDetails extends AggregateRoot {
  readonly #hostId: string;
  #iban: string;
  #holder: string;
  #ibanChangedAt: string;

  private constructor(id: Id, fields: Omit<BankDetailsSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#hostId = fields.hostId;
    this.#iban = fields.iban;
    this.#holder = fields.holder;
    this.#ibanChangedAt = fields.ibanChangedAt;
  }

  /** A host's first bank details. The IBAN and the holder are the domain's to refuse. */
  static register(set: { hostId: string; iban: unknown; holder: unknown }, at: Date): IResult<BankDetails> {
    const iban = parseIban(set.iban);
    if (iban.isFailure()) return Result.fail(iban.error);
    const holder = parseHolder(set.holder);
    if (holder.isFailure()) return Result.fail(holder.error);

    const details = new BankDetails(
      Id.generate(),
      { hostId: set.hostId, iban: iban.data, holder: holder.data, ibanChangedAt: at.toISOString() },
      0,
    );
    details.record(
      BankDetailsSetEvent.set({
        bankDetailsId: details._id.value,
        hostId: set.hostId,
        ibanChanged: true,
        changeId: Id.generate().value,
        ibanEnding: iban.data.slice(-4),
        at: at.toISOString(),
      }),
    );
    return Result.ok(details);
  }

  /** Rebuilds the details from storage. It records nothing, and throws on what no rule would have let in. */
  static fromSnapshot(snapshot: BankDetailsSnapshot): BankDetails {
    const iban = parseIban(snapshot.iban);
    const holder = parseHolder(snapshot.holder);
    if (iban.isFailure() || holder.isFailure() || Number.isNaN(Date.parse(snapshot.ibanChangedAt))) {
      throw new Error(`Stored bank details ${snapshot.id} are corrupted`);
    }
    const { id, version, ...fields } = snapshot;
    return new BankDetails(new Id(id), { ...fields, iban: iban.data }, version);
  }

  /**
   * Replaces the IBAN and the holder. A refused value leaves the details as they were. The instant the IBAN took its value moves only
   * for another IBAN; the very same details again are nothing new and record nothing.
   */
  replace(iban: unknown, holder: unknown, at: Date): IResult<undefined> {
    const nextIban = parseIban(iban);
    if (nextIban.isFailure()) return Result.fail(nextIban.error);
    const nextHolder = parseHolder(holder);
    if (nextHolder.isFailure()) return Result.fail(nextHolder.error);

    const ibanChanged = nextIban.data !== this.#iban;
    if (!ibanChanged && nextHolder.data === this.#holder) return Result.ok();

    this.#iban = nextIban.data;
    this.#holder = nextHolder.data;
    if (ibanChanged) this.#ibanChangedAt = at.toISOString();
    this.record(
      BankDetailsSetEvent.set({
        bankDetailsId: this._id.value,
        hostId: this.#hostId,
        ibanChanged,
        changeId: Id.generate().value,
        ibanEnding: this.#iban.slice(-4),
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  get hostId(): string {
    return this.#hostId;
  }

  get iban(): string {
    return this.#iban;
  }

  get holder(): string {
    return this.#holder;
  }

  get ibanChangedAt(): string {
    return this.#ibanChangedAt;
  }

  toSnapshot(): BankDetailsSnapshot {
    return {
      id: this._id.value,
      hostId: this.#hostId,
      iban: this.#iban,
      holder: this.#holder,
      ibanChangedAt: this.#ibanChangedAt,
      version: this.version,
    };
  }
}

export function parseHolder(raw: unknown): IResult<string> {
  if (typeof raw !== 'string' || raw.trim() === '' || raw.length > MAX_HOLDER) {
    return Result.fail(new InvalidHolder(raw));
  }
  return Result.ok(raw);
}
