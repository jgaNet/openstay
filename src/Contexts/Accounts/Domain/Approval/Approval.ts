import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import {
  ApprovalExecutedEvent,
  ApprovalFailedEvent,
  ApprovalGrantedEvent,
  ApprovalRefusedEvent,
  ApprovalRequestedEvent,
  ApprovalRetriedEvent,
  ApprovalUsedEvent,
} from './ApprovalEvents';
import {
  ApprovalAlreadyGranted,
  ApprovalAlreadyUsed,
  ApprovalExpired,
  ApprovalMismatch,
  ApprovalNotGranted,
  ApprovalRefused,
  NotYourApproval,
} from './ApprovalExceptions';
import { ApprovalError, ApprovalStatus } from './ApprovalReadModels';

/** An approval waits a day at most, whatever the asker says (ADR 155): a link the person was handed does not stand for weeks. */
export const APPROVAL_LONGEST_SECONDS = 24 * 60 * 60;

export interface ApprovalSnapshot {
  id: string;
  accountId: string;
  operation: string;
  intentionId: string;
  digest: string;
  /** The operation's arguments beside the intention, by name (ADR 119); `{}` when none were given. */
  arguments: Record<string, unknown>;
  /** The client that asked, acting for the account under a delegation (ADR 104), or null when the person asked themselves. */
  clientId: string | null;
  clientName: string | null;
  requestedAt: string;
  expiresAt: string;
  grantedAt: string | null;
  /** When the operation took the approval to run on it; null while nothing runs on it, and again once it was given back. */
  usedAt: string | null;
  executedAt: string | null;
  failedAt: string | null;
  refusedAt: string | null;
  /** The operation's answer when it ran (ADR 119), a JSON value; null otherwise. */
  result: unknown;
  /** The rule that refused the operation, while the approval stands failed. */
  error: ApprovalError | null;
  version: number;
}

type Client = { id: string; name: string | null };

/**
 * How long an operation may run on an approval before it is taken as stopped (ADR 203): far longer than any command, the provider's
 * timeouts included. Past it, the approval may be used again, and the sweep recovers it; the operation's run key keeps it from
 * running twice.
 */
export const APPROVAL_RUN_LEASE_MS = 5 * 60_000;

/**
 * The person's consent to one engaging operation on one intention (ADR 100, ADR 119): asked by whoever prepares the intention (an
 * agent, through the transport), with the operation's arguments; granted, or refused for good, by the person alone, on Akoste's
 * page; used once by the operation's handler, which asks for the operation and the intention's digest as they are now; and settled
 * by the operation's outcome — executed with its result, or failed with the rule that refused it and given back, to be tried again
 * while the digest stands and it has not expired. Accounts knows nothing of the intention beyond its id, the digest and the
 * arguments it was handed; a digest that differs at use is an intention that changed, and the approval is void for it.
 */
export class Approval extends AggregateRoot {
  readonly #accountId: Id;
  readonly #operation: string;
  readonly #intentionId: string;
  readonly #digest: string;
  readonly #arguments: Record<string, unknown>;
  readonly #client: Client | null;
  readonly #requestedAt: Date;
  readonly #expiresAt: Date;
  #grantedAt: Date | null;
  #usedAt: Date | null;
  #executedAt: Date | null;
  #failedAt: Date | null;
  #refusedAt: Date | null;
  #result: unknown;
  #error: ApprovalError | null;

  private constructor(
    id: Id,
    accountId: Id,
    intention: { operation: string; intentionId: string; digest: string; arguments: Record<string, unknown> },
    client: Client | null,
    times: {
      requestedAt: Date;
      expiresAt: Date;
      grantedAt: Date | null;
      usedAt: Date | null;
      executedAt: Date | null;
      failedAt: Date | null;
      refusedAt: Date | null;
    },
    outcome: { result: unknown; error: ApprovalError | null },
    version: number,
  ) {
    super(id, version);
    this.#accountId = accountId;
    this.#operation = intention.operation;
    this.#intentionId = intention.intentionId;
    this.#digest = intention.digest;
    this.#arguments = intention.arguments;
    this.#client = client;
    this.#requestedAt = times.requestedAt;
    this.#expiresAt = times.expiresAt;
    this.#grantedAt = times.grantedAt;
    this.#usedAt = times.usedAt;
    this.#executedAt = times.executedAt;
    this.#failedAt = times.failedAt;
    this.#refusedAt = times.refusedAt;
    this.#result = outcome.result;
    this.#error = outcome.error;
  }

  /**
   * Asks the account for an approval; refused when the intention has expired already (ApprovalExpired). The client that asks for
   * the account, when one does (ADR 104), is kept, so that the person reads who asked; so are the operation's arguments (ADR 119),
   * which the operation runs with once granted. It expires when the asker says, and a day after it is asked for at the latest
   * (ADR 155). Records `ApprovalRequested`.
   */
  static request({
    accountId,
    operation,
    intentionId,
    digest,
    arguments: args = {},
    client = null,
    expiresAt,
    at,
  }: {
    accountId: Id;
    operation: string;
    intentionId: string;
    digest: string;
    arguments?: Record<string, unknown>;
    client?: Client | null;
    expiresAt: Date;
    at: Date;
  }): IResult<Approval> {
    if (expiresAt.getTime() <= at.getTime()) return Result.fail(new ApprovalExpired(expiresAt.toISOString()));
    const until = new Date(Math.min(expiresAt.getTime(), at.getTime() + APPROVAL_LONGEST_SECONDS * 1000));

    const approval = new Approval(
      Id.generate(),
      accountId,
      { operation, intentionId, digest, arguments: args },
      client,
      {
        requestedAt: at,
        expiresAt: until,
        grantedAt: null,
        usedAt: null,
        executedAt: null,
        failedAt: null,
        refusedAt: null,
      },
      { result: null, error: null },
      0,
    );
    approval.record(
      ApprovalRequestedEvent.set({
        approvalId: approval._id.value,
        accountId: accountId.value,
        operation,
        intentionId,
        clientId: client?.id ?? null,
        expiresAt: until.toISOString(),
      }),
    );
    return Result.ok(approval);
  }

  /** Rebuilds an approval from storage. It records nothing, and throws on a time it cannot read. */
  static fromSnapshot(snapshot: ApprovalSnapshot): Approval {
    type TimeField = 'requestedAt' | 'expiresAt' | 'grantedAt' | 'usedAt' | 'executedAt' | 'failedAt' | 'refusedAt';
    const time = (field: TimeField): Date | null => {
      const raw = snapshot[field];
      if (raw === null || raw === undefined) return null;
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) throw new Error(`Approval ${snapshot.id} holds an invalid ${field}`);
      return date;
    };
    const requestedAt = time('requestedAt');
    const expiresAt = time('expiresAt');
    if (!requestedAt || !expiresAt) throw new Error(`Approval ${snapshot.id} holds no time`);
    const args = snapshot.arguments ?? {};
    if (typeof args !== 'object' || Array.isArray(args))
      throw new Error(`Approval ${snapshot.id} holds invalid arguments`);

    return new Approval(
      new Id(snapshot.id),
      new Id(snapshot.accountId),
      { operation: snapshot.operation, intentionId: snapshot.intentionId, digest: snapshot.digest, arguments: args },
      snapshot.clientId === null ? null : { id: snapshot.clientId, name: snapshot.clientName },
      {
        requestedAt,
        expiresAt,
        grantedAt: time('grantedAt'),
        usedAt: time('usedAt'),
        executedAt: time('executedAt'),
        failedAt: time('failedAt'),
        refusedAt: time('refusedAt'),
      },
      { result: snapshot.result ?? null, error: snapshot.error ?? null },
      snapshot.version,
    );
  }

  /**
   * The person grants: refused to anyone else (NotYourApproval), once refused (ApprovalRefused), after the expiry
   * (ApprovalExpired), and twice (ApprovalAlreadyGranted; ApprovalAlreadyUsed once it was used). Records `ApprovalGranted`, with
   * what the operation runs with, which Accounts then announces (ADR 119).
   */
  grant({ by, at }: { by: Id; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    if (this.#refusedAt) return Result.fail(new ApprovalRefused());
    if (this.#usedAt || this.#executedAt) return Result.fail(new ApprovalAlreadyUsed());
    if (this.#grantedAt) return Result.fail(new ApprovalAlreadyGranted());
    if (this.expired(at)) return Result.fail(new ApprovalExpired(this.#expiresAt.toISOString()));

    this.#grantedAt = at;
    this.record(
      ApprovalGrantedEvent.set({
        approvalId: this._id.value,
        accountId: this.#accountId.value,
        clientId: this.#client?.id ?? null,
        operation: this.#operation,
        intentionId: this.#intentionId,
        arguments: this.#arguments,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * The person says no, on Akoste's page (ADR 119), for good: refused to anyone else (NotYourApproval), twice (ApprovalRefused),
   * once granted (ApprovalAlreadyGranted; ApprovalAlreadyUsed once its operation ran), and after the expiry (ApprovalExpired).
   * Records `ApprovalRefused`.
   */
  refuse({ by, at }: { by: Id; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    if (this.#refusedAt) return Result.fail(new ApprovalRefused());
    if (this.#usedAt || this.#executedAt) return Result.fail(new ApprovalAlreadyUsed());
    if (this.#grantedAt) return Result.fail(new ApprovalAlreadyGranted());
    if (this.expired(at)) return Result.fail(new ApprovalExpired(this.#expiresAt.toISOString()));

    this.#refusedAt = at;
    this.record(
      ApprovalRefusedEvent.set({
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
   * The person asks for the operation to be tried again (ADR 119): a failed approval, or a granted one never settled. Refused to
   * anyone else (NotYourApproval), once refused (ApprovalRefused), once its operation ran (ApprovalAlreadyUsed), before the person
   * granted (ApprovalNotGranted), and after the expiry (ApprovalExpired). The failure is forgotten, the approval stands granted, and
   * `ApprovalRetried` announces the grant again.
   */
  retry({ by, at }: { by: Id; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    if (this.#refusedAt) return Result.fail(new ApprovalRefused());
    if (this.#executedAt) return Result.fail(new ApprovalAlreadyUsed());
    if (!this.#grantedAt) return Result.fail(new ApprovalNotGranted());
    if (this.expired(at)) return Result.fail(new ApprovalExpired(this.#expiresAt.toISOString()));

    this.#failedAt = null;
    this.#error = null;
    this.record(
      ApprovalRetriedEvent.set({
        approvalId: this._id.value,
        accountId: this.#accountId.value,
        clientId: this.#client?.id ?? null,
        operation: this.#operation,
        intentionId: this.#intentionId,
        arguments: this.#arguments,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * The operation runs on the approval: refused to another account (NotYourApproval), and to a client other than the one that asked
   * for it (NotYourApproval: a client uses only the approvals it asked for, ADR 203; the person, calling with no client, uses their
   * own whoever asked), once the person refused it
   * (ApprovalRefused), twice (ApprovalAlreadyUsed: an operation that ran, or one running now, whatever the thing is now; one
   * running past APPROVAL_RUN_LEASE_MS stopped, and the approval is used again, its run key keeping the operation from running
   * twice, ADR 203), for
   * another operation, another intention, arguments other than the ones the person read, or an intention whose digest is not the
   * one approved (ApprovalMismatch), before the person granted (ApprovalNotGranted), and after the expiry (ApprovalExpired).
   * The digest is handed by whoever asked, and only the operation's context can compute it; the arguments are what the person read
   * on the page. Each argument the operation runs with is the one approved, so that an approval read for one amount never runs for
   * another, whichever digest it was asked with. Records `ApprovalUsed`.
   */
  use({
    by,
    client,
    operation,
    intentionId,
    arguments: args,
    digest,
    at,
  }: {
    by: Id;
    /** The client the operation runs for, null when the person calls themselves. */
    client: string | null;
    operation: string;
    intentionId: string;
    /** The arguments the operation runs with, beside its intention, by the names the approval carries them under. */
    arguments: Record<string, unknown>;
    digest: string;
    at: Date;
  }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    if (client !== null && client !== this.#client?.id) return Result.fail(new NotYourApproval());
    if (this.#refusedAt) return Result.fail(new ApprovalRefused());
    if (this.#executedAt || (this.#usedAt && !this.stalled(at))) return Result.fail(new ApprovalAlreadyUsed());
    const differs = [
      ...(operation !== this.#operation ? ['operation'] : []),
      ...(intentionId !== this.#intentionId ? ['intentionId'] : []),
      ...(digest !== this.#digest ? ['digest'] : []),
      ...(!sameArguments(args, this.#arguments) ? ['arguments'] : []),
    ];
    if (differs.length) return Result.fail(new ApprovalMismatch(differs));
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

  /** The operation it was used for failed with no rule's refusal (ADR 119): the approval may be used once more. Nothing is recorded. */
  giveBack({ by }: { by: Id }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    if (this.#executedAt) return Result.ok();
    this.#usedAt = null;
    return Result.ok();
  }

  /**
   * The operation ran on the approval (ADR 119): the approval is executed, with the command's answer, a JSON value. Refused to
   * another account (NotYourApproval), once refused (ApprovalRefused), before the person granted (ApprovalNotGranted), and once
   * executed already (ApprovalAlreadyUsed: an outcome is said once). Records `ApprovalExecuted`.
   */
  settleExecuted({ by, result, at }: { by: Id; result: unknown; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    if (this.#refusedAt) return Result.fail(new ApprovalRefused());
    if (this.#executedAt) return Result.fail(new ApprovalAlreadyUsed());
    if (!this.#grantedAt) return Result.fail(new ApprovalNotGranted());

    const answered = result === undefined ? null : JSON.parse(JSON.stringify(result));
    this.#executedAt = at;
    this.#usedAt = this.#usedAt ?? at;
    this.#result = answered;
    this.#failedAt = null;
    this.#error = null;
    this.record(
      ApprovalExecutedEvent.set({
        approvalId: this._id.value,
        accountId: this.#accountId.value,
        operation: this.#operation,
        intentionId: this.#intentionId,
        result: JSON.stringify(answered),
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * A rule refused the operation the approval was granted for (ADR 119): the approval is failed, with the rule's name and status,
   * and given back, to be tried again while the digest stands and it has not expired. Refused to another account
   * (NotYourApproval), once refused (ApprovalRefused), once executed (ApprovalAlreadyUsed), and before the person granted
   * (ApprovalNotGranted). A failure said of an approval already failed and given back changes nothing: the outcome reaches Accounts
   * from the command and from the reaction that ran it. Records `ApprovalFailed`.
   */
  settleFailed({ by, error, at }: { by: Id; error: ApprovalError; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourApproval());
    if (this.#refusedAt) return Result.fail(new ApprovalRefused());
    if (this.#executedAt) return Result.fail(new ApprovalAlreadyUsed());
    if (!this.#grantedAt) return Result.fail(new ApprovalNotGranted());
    if (this.#failedAt && !this.#usedAt) return Result.ok();

    this.#failedAt = at;
    this.#usedAt = null;
    this.#error = { name: error.name, status: error.status };
    this.record(
      ApprovalFailedEvent.set({
        approvalId: this._id.value,
        accountId: this.#accountId.value,
        operation: this.#operation,
        intentionId: this.#intentionId,
        error: error.name,
        status: error.status,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /**
   * An operation that stopped on the approval (ADR 203): used past APPROVAL_RUN_LEASE_MS and never settled. Recovered by the sweep:
   * executed, when the operation's run is recorded (`settleExecuted`), or given back otherwise, here, and announced again while it is
   * valid (`ApprovalRetried`), so that the operation runs once. It does nothing for an approval that is not stalled. Past its expiry, it is given back and announced to nobody.
   */
  recover({ at }: { at: Date }): IResult<undefined> {
    if (!this.executing || !this.stalled(at)) return Result.ok();
    this.#usedAt = null;
    if (this.expired(at)) return Result.ok();
    this.record(
      ApprovalRetriedEvent.set({
        approvalId: this._id.value,
        accountId: this.#accountId.value,
        clientId: this.#client?.id ?? null,
        operation: this.#operation,
        intentionId: this.#intentionId,
        arguments: this.#arguments,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** Whether its operation stopped on it: running for longer than APPROVAL_RUN_LEASE_MS (ADR 203). */
  stalled(at: Date): boolean {
    return this.executing && at.getTime() - (this.#usedAt as Date).getTime() >= APPROVAL_RUN_LEASE_MS;
  }

  expired(at: Date): boolean {
    return at.getTime() > this.#expiresAt.getTime();
  }

  /** Where it stands at `at`: refused and executed for good; past its expiry otherwise; then failed, granted or pending. */
  status(at: Date): ApprovalStatus {
    if (this.#refusedAt) return 'refused';
    if (this.#executedAt) return 'executed';
    if (this.expired(at)) return 'expired';
    if (this.#failedAt) return 'failed';
    return this.#grantedAt ? 'granted' : 'pending';
  }

  /** Whether its operation is running on it now: used, and not settled yet. */
  get executing(): boolean {
    return this.#usedAt !== null && this.#executedAt === null && this.#refusedAt === null;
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

  get arguments(): Record<string, unknown> {
    return this.#arguments;
  }

  get expiresAt(): Date {
    return this.#expiresAt;
  }

  /** The client that asked for the account, or null when the person asked themselves. */
  get client(): Client | null {
    return this.#client;
  }

  toSnapshot(): ApprovalSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId.value,
      operation: this.#operation,
      intentionId: this.#intentionId,
      digest: this.#digest,
      arguments: this.#arguments,
      clientId: this.#client?.id ?? null,
      clientName: this.#client?.name ?? null,
      requestedAt: this.#requestedAt.toISOString(),
      expiresAt: this.#expiresAt.toISOString(),
      grantedAt: this.#grantedAt?.toISOString() ?? null,
      usedAt: this.#usedAt?.toISOString() ?? null,
      executedAt: this.#executedAt?.toISOString() ?? null,
      failedAt: this.#failedAt?.toISOString() ?? null,
      refusedAt: this.#refusedAt?.toISOString() ?? null,
      result: this.#result,
      error: this.#error,
      version: this.version,
    };
  }
}

/**
 * Whether each argument an operation runs with is the one the approval carries under that name: compared as JSON values, whatever
 * the order of an object's keys. An argument the operation runs with and the approval does not carry differs; one the approval
 * carries and the operation does not run with is no part of what runs.
 */
function sameArguments(running: Record<string, unknown>, approved: Record<string, unknown>): boolean {
  return Object.entries(running).every(
    ([name, value]) =>
      value === undefined || (Object.hasOwn(approved, name) && canonical(value) === canonical(approved[name])),
  );
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
        )
      : inner,
  );
}
