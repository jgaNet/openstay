import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { parseHolder } from './BankDetails';
import { BankDetailsProposalAppliedEvent, BankDetailsProposedEvent } from './BankDetailsEvents';
import { BankDetailsProposalAlreadyApplied, BankDetailsProposalExpired } from './BankDetailsExceptions';
import { parseIban } from './Iban';

/** How long a proposal may be applied for, from the moment it is made: thirty minutes, in milliseconds (ADR 100). */
export const PROPOSAL_TTL_MS = 30 * 60_000;

export interface BankDetailsProposalSnapshot {
  id: string;
  hostId: string;
  iban: string;
  holder: string;
  /** When it was proposed and until when it may be applied, ISO instants. */
  proposedAt: string;
  expiresAt: string;
  /** When it was applied, an ISO instant; null until then. */
  appliedAt: string | null;
  version: number;
}

/** Where a proposal stands at a moment: waiting to be applied, applied, or past its expiry. */
export type BankDetailsProposalStatus = 'proposed' | 'applied' | 'expired';

/**
 * The stored intention of setting a host's bank details (ADR 100): the IBAN and the holder as the details would keep them, kept
 * from the moment an agent proposes them until the person has read them in clear on Port Ouvert's page and approved, and the handler
 * applies them. A proposal carries what the details would refuse nothing of: it is refused at once otherwise. It is applied once,
 * within its time, and the details are set from it and not from what is sent with the approval.
 */
export class BankDetailsProposal extends AggregateRoot {
  readonly #hostId: string;
  readonly #iban: string;
  readonly #holder: string;
  readonly #proposedAt: string;
  readonly #expiresAt: string;
  #appliedAt: string | null;

  private constructor(id: Id, fields: Omit<BankDetailsProposalSnapshot, 'id' | 'version'>, version: number) {
    super(id, version);
    this.#hostId = fields.hostId;
    this.#iban = fields.iban;
    this.#holder = fields.holder;
    this.#proposedAt = fields.proposedAt;
    this.#expiresAt = fields.expiresAt;
    this.#appliedAt = fields.appliedAt;
  }

  /** A host's proposal of the details they will be paid on. The IBAN and the holder are the domain's to refuse, as for the details. */
  static propose(set: { hostId: string; iban: unknown; holder: unknown }, at: Date): IResult<BankDetailsProposal> {
    const iban = parseIban(set.iban);
    if (iban.isFailure()) return Result.fail(iban.error);
    const holder = parseHolder(set.holder);
    if (holder.isFailure()) return Result.fail(holder.error);

    const proposal = new BankDetailsProposal(
      Id.generate(),
      {
        hostId: set.hostId,
        iban: iban.data,
        holder: holder.data,
        proposedAt: at.toISOString(),
        expiresAt: new Date(at.getTime() + PROPOSAL_TTL_MS).toISOString(),
        appliedAt: null,
      },
      0,
    );
    proposal.record(BankDetailsProposedEvent.set({ proposalId: proposal._id.value, hostId: set.hostId }));
    return Result.ok(proposal);
  }

  /** Rebuilds a proposal from storage. It records nothing, and throws on what no rule would have let in. */
  static fromSnapshot(snapshot: BankDetailsProposalSnapshot): BankDetailsProposal {
    const iban = parseIban(snapshot.iban);
    const holder = parseHolder(snapshot.holder);
    if (
      iban.isFailure() ||
      holder.isFailure() ||
      Number.isNaN(Date.parse(snapshot.proposedAt)) ||
      Number.isNaN(Date.parse(snapshot.expiresAt)) ||
      (snapshot.appliedAt !== null && Number.isNaN(Date.parse(snapshot.appliedAt)))
    ) {
      throw new Error(`Stored bank details proposal ${snapshot.id} is corrupted`);
    }
    const { id, version, ...fields } = snapshot;
    return new BankDetailsProposal(new Id(id), { ...fields, iban: iban.data }, version);
  }

  /** Where the proposal stands at `at`: applied stays applied; otherwise proposed until its expiry, expired after. */
  statusAt(at: Date): BankDetailsProposalStatus {
    if (this.#appliedAt !== null) return 'applied';
    return at.getTime() < Date.parse(this.#expiresAt) ? 'proposed' : 'expired';
  }

  /** The handler applies the proposal, once and within its time: the details are then set from what it carries. */
  markApplied(at: Date): IResult<undefined> {
    if (this.#appliedAt !== null) return Result.fail(new BankDetailsProposalAlreadyApplied(this._id.value));
    if (this.statusAt(at) === 'expired') return Result.fail(new BankDetailsProposalExpired(this._id.value));

    this.#appliedAt = at.toISOString();
    this.record(BankDetailsProposalAppliedEvent.set({ proposalId: this._id.value, hostId: this.#hostId }));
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

  toSnapshot(): BankDetailsProposalSnapshot {
    return {
      id: this._id.value,
      hostId: this.#hostId,
      iban: this.#iban,
      holder: this.#holder,
      proposedAt: this.#proposedAt,
      expiresAt: this.#expiresAt,
      appliedAt: this.#appliedAt,
      version: this.version,
    };
  }
}
