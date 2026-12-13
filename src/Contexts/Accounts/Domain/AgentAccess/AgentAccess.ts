import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { AgentAccessGrantedEvent, AgentAccessRevokedEvent, AgentScopesWidenedEvent } from './AgentAccessEvents';
import { AccessRevoked, AgentAccessAlreadyRevoked, NotYourAgentAccess } from './AgentAccessExceptions';
import { DelegationScope, delegationScopesOf } from './Scopes';

export interface AgentAccessSnapshot {
  id: string;
  accountId: string;
  clientId: string;
  clientName: string | null;
  scopes: string[];
  grantedAt: string;
  lastUsedAt: string;
  /** When the account revoked the access, null while it stands. */
  revokedAt: string | null;
  version: number;
}

/** What a call says of the client that makes it, as the transport hands it over. */
export interface AgentCall {
  clientId: string;
  /** The client's name when the channel knows one (the MCP client's own), null otherwise. */
  clientName: string | null;
  /** The words of the token's `scope` claim; only the delegation scopes among them count. */
  scopes: readonly string[];
}

/**
 * A delegation: what Port Ouvert still allows a client to do for an account (ADR 104), beside what the provider's token says it
 * was granted. It is made the first time the pair calls, notes each later call (when, and the widest scopes seen), and is
 * revoked by the account: from then on every call of the pair is refused, however valid the token, until the person consents
 * to the client again on Port Ouvert's own consent page, which grants the access anew (ADR 138). The
 * scopes it keeps are a record of what the person lent, never a right of their own: the transport holds a call to the
 * token's scopes, and the aggregate the person reaches decides what the person may do.
 */
export class AgentAccess extends AggregateRoot {
  readonly #accountId: Id;
  readonly #clientId: string;
  #clientName: string | null;
  #scopes: DelegationScope[];
  #grantedAt: Date;
  #lastUsedAt: Date;
  #revokedAt: Date | null;

  private constructor(
    id: Id,
    accountId: Id,
    clientId: string,
    clientName: string | null,
    scopes: DelegationScope[],
    grantedAt: Date,
    lastUsedAt: Date,
    revokedAt: Date | null,
    version: number,
  ) {
    super(id, version);
    this.#accountId = accountId;
    this.#clientId = clientId;
    this.#clientName = clientName;
    this.#scopes = scopes;
    this.#grantedAt = grantedAt;
    this.#lastUsedAt = lastUsedAt;
    this.#revokedAt = revokedAt;
  }

  /** The first call of the pair opens the access, with the delegation scopes the call carries. Records `AgentAccessGranted`. */
  static open({ accountId, call, at }: { accountId: Id; call: AgentCall; at: Date }): IResult<AgentAccess> {
    const scopes = delegationScopesOf(call.scopes);
    const access = new AgentAccess(Id.generate(), accountId, call.clientId, call.clientName, scopes, at, at, null, 0);
    access.record(
      AgentAccessGrantedEvent.set({
        accessId: access._id.value,
        accountId: accountId.value,
        clientId: call.clientId,
        scopes: [...scopes],
      }),
    );
    return Result.ok(access);
  }

  /** Rebuilds an access from storage. It records nothing, and throws on a time it cannot read. */
  static fromSnapshot(snapshot: AgentAccessSnapshot): AgentAccess {
    const time = (field: 'grantedAt' | 'lastUsedAt' | 'revokedAt'): Date | null => {
      const raw = snapshot[field];
      if (raw === null) return null;
      const date = new Date(raw);
      if (Number.isNaN(date.getTime())) throw new Error(`AgentAccess ${snapshot.id} holds an invalid ${field}`);
      return date;
    };
    const grantedAt = time('grantedAt');
    const lastUsedAt = time('lastUsedAt');
    if (!grantedAt || !lastUsedAt) throw new Error(`AgentAccess ${snapshot.id} holds no time`);

    return new AgentAccess(
      new Id(snapshot.id),
      new Id(snapshot.accountId),
      snapshot.clientId,
      snapshot.clientName,
      delegationScopesOf(snapshot.scopes),
      grantedAt,
      lastUsedAt,
      time('revokedAt'),
      snapshot.version,
    );
  }

  /**
   * A later call of the pair: refused once the account revoked the access (AccessRevoked); otherwise noted, with the client's
   * name when the call brings one, and the scopes widened to what the call carries. Records `AgentScopesWidened` when it does.
   */
  noteCall({ call, at }: { call: AgentCall; at: Date }): IResult<undefined> {
    if (this.#revokedAt) return Result.fail(new AccessRevoked());

    this.#lastUsedAt = at;
    if (call.clientName) this.#clientName = call.clientName;
    const widened = delegationScopesOf([...this.#scopes, ...call.scopes]);
    if (widened.length > this.#scopes.length) {
      this.#scopes = widened;
      this.record(
        AgentScopesWidenedEvent.set({
          accessId: this._id.value,
          accountId: this.#accountId.value,
          clientId: this.#clientId,
          scopes: [...widened],
        }),
      );
    }
    return Result.ok();
  }

  /**
   * The person consents to the client on Port Ouvert's consent page (ADR 138). An access that stands takes the consent as a call
   * (`noteCall`). A revoked one is granted anew: it stands again from `at`, with only the scopes this consent gives (none of
   * those lent before the revocation), and records `AgentAccessGranted` as a first grant does. A call alone never does this:
   * only the person's consent lifts a revocation.
   */
  consent({ call, at }: { call: AgentCall; at: Date }): IResult<undefined> {
    if (!this.#revokedAt) return this.noteCall({ call, at });

    const scopes = delegationScopesOf(call.scopes);
    this.#revokedAt = null;
    this.#grantedAt = at;
    this.#lastUsedAt = at;
    this.#scopes = scopes;
    if (call.clientName) this.#clientName = call.clientName;
    this.record(
      AgentAccessGrantedEvent.set({
        accessId: this._id.value,
        accountId: this.#accountId.value,
        clientId: this.#clientId,
        scopes: [...scopes],
      }),
    );
    return Result.ok();
  }

  /**
   * The account revokes the access: refused to anyone else (NotYourAgentAccess), and when it was revoked already
   * (AgentAccessAlreadyRevoked). Records `AgentAccessRevoked`, with who and when, for the audit and for the provider.
   */
  revoke({ by, at }: { by: Id; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourAgentAccess());
    if (this.#revokedAt) return Result.fail(new AgentAccessAlreadyRevoked());

    this.#revokedAt = at;
    this.record(
      AgentAccessRevokedEvent.set({
        accessId: this._id.value,
        accountId: this.#accountId.value,
        clientId: this.#clientId,
        by: by.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  get accountId(): Id {
    return this.#accountId;
  }

  get clientId(): string {
    return this.#clientId;
  }

  get scopes(): readonly DelegationScope[] {
    return this.#scopes;
  }

  /** Whether the client may still act for the account. */
  get stands(): boolean {
    return this.#revokedAt === null;
  }

  toSnapshot(): AgentAccessSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId.value,
      clientId: this.#clientId,
      clientName: this.#clientName,
      scopes: [...this.#scopes],
      grantedAt: this.#grantedAt.toISOString(),
      lastUsedAt: this.#lastUsedAt.toISOString(),
      revokedAt: this.#revokedAt?.toISOString() ?? null,
      version: this.version,
    };
  }
}
