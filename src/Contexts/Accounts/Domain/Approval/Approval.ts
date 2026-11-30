import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { ApprovalGrantedEvent, ApprovalRequestedEvent, ApprovalUsedEvent } from './ApprovalEvents';
import {
  ApprovalAlreadyGranted,
  ApprovalAlreadyUsed,
  ApprovalExpired,
  ApprovalMismatch,
  ApprovalNotGranted,
  NotYourApproval,
} from './ApprovalExceptions';
import { ApprovalStatus } from './ApprovalReadModels';

export interface ApprovalSnapshot {
  id: string;
  accountId: string;
  operation: string;
  intentionId: string;
  digest: string;
  /** The client that asked, acting for the account under a delegation (ADR 104), or null when the person asked themselves. */
  clientId: string | null;
  clientName: string | null;
  requestedAt: string;
  expiresAt: string;
  grantedAt: string | null;
  usedAt: string | null;
  version: number;
}

/**
 * The person's consent to one engaging operation on one intention (ADR 100): asked by whoever prepares the intention (an agent,
 * through the transport), granted by the person alone, on OpenStay's page, and used once by the operation's handler, which asks
 * for the operation and the intention's digest as they are now. Accounts knows nothing of the intention beyond its id and the
 * digest it was handed; a digest that differs at use is an intention that changed, and the approval is void for it. It expires
 * with the intention. An operation refused after the use gives the approval back.
 */
export class Approval extends AggregateRoot {
  readonly #accountId: Id;
  readonly #operation: string;
  readonly #intentionId: string;
  readonly #digest: string;
  readonly #client: { id: string; name: string | null } | null;
  readonly #requestedAt: Date;
  readonly #expiresAt: Date;
  #grantedAt: Date | null;
  #usedAt: Date | null;

  private constructor(
    id: Id,
    accountId: Id,
    operation: string,
    intentionId: string,
    digest: string,
    client: { id: string; name: string | null } | null,
    requestedAt: Date,
    expiresAt: Date,
    grantedAt: Date | null,
    usedAt: Date | null,
    version: number,
  ) {
    super(id, version);
    this.#accountId = accountId;
    this.#operation = operation;
    this.#intentionId = intentionId;
    this.#digest = digest;
    this.#client = client;
    this.#requestedAt = requestedAt;
    this.#expiresAt = expiresAt;
    this.#grantedAt = grantedAt;
    this.#usedAt = usedAt;
  }

  /**
   * Asks the account for an approval; refused when the intention has expired already (ApprovalExpired). The client that asks for
   * the account, when one does (ADR 104), is kept, so that the person reads who asked. Records `ApprovalRequested`.
   */
  static request({
    accountId,
    operation,
    intentionId,
    digest,
    client = null,
    expiresAt,
    at,
  }: {
    accountId: Id;
    operation: string;
    intentionId: string;
    digest: string;
    client?: { id: string; name: string | null } | null;
    expiresAt: Date;
    at: Date;
  }): IResult<Approval> {
    if (expiresAt.getTime() <= at.getTime()) return Result.fail(new ApprovalExpired(expiresAt.toISOString()));

    const approval = new Approval(
      Id.generate(),
      accountId,
      operation,
      intentionId,
      digest,
      client,
      at,
      expiresAt,
      null,
      null,
      0,
    );
    approval.record(
      ApprovalRequestedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        operation,
        intentionId,
        clientId: client?.id ?? null,
        expiresAt: expiresAt.toISOString(),
      }),
    );
    return Result.ok(approval);
  }

  /** Rebuilds an approval from storage. It records nothing, and throws on a time it cannot read. */
  static fromSnapshot(snapshot: ApprovalSnapshot): Approval {
    const time = (field: 'requestedAt' | 'expiresAt' | 'grantedAt' | 'usedAt'): Date | null => {
      const raw = snapshot[field];
      if (raw === null) return null;
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) throw new Error(`Approval ${snapshot.id} holds an invalid ${field}`);
      return date;
    };
    const requestedAt = time('requestedAt');
    const expiresAt = time('expiresAt');
    if (!requestedAt || !expiresAt) throw new Error(`Approval ${snapshot.id} holds no time`);

    return new Approval(
      new Id(snapshot.id),
      new Id(snapshot.accountId),
      snapshot.operation,
      snapshot.intentionId,
      snapshot.digest,
      snapshot.clientId === null ? null : { id: snapshot.clientId, name: snapshot.clientName },
      requestedAt,
      expiresAt,
      time('grantedAt'),
      time('usedAt'),
      snapshot.version,
    );
  }

  /**
   * The person grants: refused to anyone else (NotYourApproval), after the expiry (ApprovalExpired), and twice
   * (ApprovalAlreadyGranted; ApprovalAlreadyUsed once it was used). Records `ApprovalGranted`.
   */
  grant({ by, at }: { by: Id; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    if (this.#usedAt) return Result.fail(new ApprovalAlreadyUsed());
    if (this.#grantedAt) return Result.fail(new ApprovalAlreadyGranted());
    if (this.expired(at)) return Result.fail(new ApprovalExpired(this.#expiresAt.toISOString()));

    this.#grantedAt = at;
    this.record(
      ApprovalGrantedEvent.set({
        approvalId: this._id.value,
        accountId: this.#accountId.value,
        operation: this.#operation,
        intentionId: this.#intentionId,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * The operation runs on the approval: refused to another account (NotYourApproval), for another operation or an intention
   * whose digest is not the one approved (ApprovalMismatch), before the person granted (ApprovalNotGranted), after the expiry
   * (ApprovalExpired), and twice (ApprovalAlreadyUsed). Records `ApprovalUsed`.
   */
  use({ by, operation, digest, at }: { by: Id; operation: string; digest: string; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    if (operation !== this.#operation || digest !== this.#digest) return Result.fail(new ApprovalMismatch());
    if (this.#usedAt) return Result.fail(new ApprovalAlreadyUsed());
    if (!this.#grantedAt) return Result.fail(new ApprovalNotGranted());
    if (this.expired(at)) return Result.fail(new ApprovalExpired(this.#expiresAt.toISOString()));

    this.#usedAt = at;
    this.record(
      ApprovalUsedEvent.set({
        approvalId: this._id.value,
        accountId: this.#accountId.value,
        operation: this.#operation,
        intentionId: this.#intentionId,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** The operation it was used for was refused after all: the approval may be used once more. Nothing is recorded. */
  giveBack({ by }: { by: Id }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    this.#usedAt = null;
    return Result.ok();
  }

  expired(at: Date): boolean {
    return at.getTime() > this.#expiresAt.getTime();
  }

  status(at: Date): ApprovalStatus {
    if (this.#usedAt) return 'used';
    if (this.expired(at)) return 'expired';
    return this.#grantedAt ? 'granted' : 'requested';
  }

  get accountId(): Id {
    return this.#accountId;
  }

  get operation(): string {
    return this.#operation;
  }

  get intentionId(): string {
    return this.#intentionId;
  }

  get digest(): string {
    return this.#digest;
  }

  get expiresAt(): Date {
    return this.#expiresAt;
  }

  /** The client that asked for the account, or null when the person asked themselves. */
  get client(): { id: string; name: string | null } | null {
    return this.#client;
  }

  toSnapshot(): ApprovalSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId.value,
      operation: this.#operation,
      intentionId: this.#intentionId,
      digest: this.#digest,
      clientId: this.#client?.id ?? null,
      clientName: this.#client?.name ?? null,
      requestedAt: this.#requestedAt.toISOString(),
      expiresAt: this.#expiresAt.toISOString(),
      grantedAt: this.#grantedAt?.toISOString() ?? null,
      usedAt: this.#usedAt?.toISOString() ?? null,
      version: this.version,
    };
  }
}
