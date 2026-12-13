import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { SubjectLinkedEvent, SubjectUnlinkedEvent } from './AccountLinkEvents';
import { AccountEmailNotVerified, LinkAlreadyRemoved, NotYourLink, UnknownSubject } from './AccountLinkExceptions';

export interface AccountLinkSnapshot {
  id: string;
  accountId: string;
  issuer: string;
  subject: string;
  linkedAt: string;
  /** When the account removed the link, null while it stands. */
  unlinkedAt: string | null;
  version: number;
}

/** What a token the authorization server issued says of the person, as the port hands it over (ADR 103). */
export interface SubjectClaims {
  issuer: string;
  subject: string;
  /** The email the issuer carries for the person, null when it carries none. */
  email: string | null;
  /** Whether the issuer vouches for that email: it had the person prove they own it. */
  emailVerified: boolean;
}

/** What the link needs to know of the account the email names, read by the handler and handed over as plain values. */
export interface LinkableAccount {
  id: Id;
  /** Whether the account verified that email on Port Ouvert (request 76). */
  emailVerified: boolean;
}

/**
 * A link between a subject the authorization server knows and a Port Ouvert account (ADR 103): made once, the first time a
 * token with that subject is seen, and from then on what says who is calling. It is made on an email both sides have
 * verified: the issuer vouching for it proves the person owns it, Port Ouvert's own verification proves the account with that
 * email is theirs too, so a sign-up with someone else's email, never verified, is never taken by the email's owner, and the
 * owner's token never lands on a stranger's account. The account reads its links and removes one; a removed link stays, with
 * the time it was removed, and a token with that subject proves nothing until the subject is linked again.
 */
export class AccountLink extends AggregateRoot {
  readonly #accountId: Id;
  readonly #issuer: string;
  readonly #subject: string;
  readonly #linkedAt: Date;
  #unlinkedAt: Date | null;

  private constructor(
    id: Id,
    accountId: Id,
    issuer: string,
    subject: string,
    linkedAt: Date,
    unlinkedAt: Date | null,
    version: number,
  ) {
    super(id, version);
    this.#accountId = accountId;
    this.#issuer = issuer;
    this.#subject = subject;
    this.#linkedAt = linkedAt;
    this.#unlinkedAt = unlinkedAt;
  }

  /**
   * Links the subject the claims name to the account its email names. Refused when the issuer carries no email or does not
   * vouch for it, or when no account carries it (UnknownSubject: the person signs up first), and when the account has not
   * verified that email on Port Ouvert (AccountEmailNotVerified). Records `SubjectLinked`.
   */
  static link({
    claims,
    account,
    at,
  }: {
    claims: SubjectClaims;
    account: LinkableAccount | null;
    at: Date;
  }): IResult<AccountLink> {
    if (!claims.email || !claims.emailVerified || !account) return Result.fail(new UnknownSubject());
    if (!account.emailVerified) return Result.fail(new AccountEmailNotVerified());

    const link = new AccountLink(Id.generate(), account.id, claims.issuer, claims.subject, at, null, 0);
    link.record(
      SubjectLinkedEvent.set({
        linkId: link._id.value,
        accountId: account.id.value,
        issuer: claims.issuer,
        subject: claims.subject,
      }),
    );
    return Result.ok(link);
  }

  /** Rebuilds a link from storage. It records nothing, and throws on a time it cannot read. */
  static fromSnapshot(snapshot: AccountLinkSnapshot): AccountLink {
    const linkedAt = new Date(snapshot.linkedAt);
    if (Number.isNaN(linkedAt.getTime())) throw new Error(`AccountLink ${snapshot.id} holds an invalid linkedAt`);
    const unlinkedAt = snapshot.unlinkedAt === null ? null : new Date(snapshot.unlinkedAt);
    if (unlinkedAt && Number.isNaN(unlinkedAt.getTime())) {
      throw new Error(`AccountLink ${snapshot.id} holds an invalid unlinkedAt`);
    }

    return new AccountLink(
      new Id(snapshot.id),
      new Id(snapshot.accountId),
      snapshot.issuer,
      snapshot.subject,
      linkedAt,
      unlinkedAt,
      snapshot.version,
    );
  }

  /**
   * The account removes the link: refused to anyone else (NotYourLink), and when it was removed already
   * (LinkAlreadyRemoved). Records `SubjectUnlinked`.
   */
  unlink({ by, at }: { by: Id; at: Date }): IResult<undefined> {
    if (!this.#accountId.equals(by)) return Result.fail(new NotYourLink());
    if (this.#unlinkedAt) return Result.fail(new LinkAlreadyRemoved());

    this.#unlinkedAt = at;
    this.record(SubjectUnlinkedEvent.set({ linkId: this._id.value, accountId: this.#accountId.value }));
    return Result.ok();
  }

  get accountId(): Id {
    return this.#accountId;
  }

  get issuer(): string {
    return this.#issuer;
  }

  get subject(): string {
    return this.#subject;
  }

  /** Whether the link still says who the subject is. */
  get stands(): boolean {
    return this.#unlinkedAt === null;
  }

  toSnapshot(): AccountLinkSnapshot {
    return {
      id: this._id.value,
      accountId: this.#accountId.value,
      issuer: this.#issuer,
      subject: this.#subject,
      linkedAt: this.#linkedAt.toISOString(),
      unlinkedAt: this.#unlinkedAt?.toISOString() ?? null,
      version: this.version,
    };
  }
}
