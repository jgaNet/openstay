import { ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';
import { InMemoryEventBus } from '@Architecture/Infrastructure/EventBus/InMemoryEventBus';
import { EventEmitter } from 'events';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { AccountLanguage } from '@Contexts/Accounts/Domain/Account/AccountLanguage';
import { AccountRoles } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { AccountLink } from '@Contexts/Accounts/Domain/AccountLink/AccountLink';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IAccountLinks } from '@Contexts/Accounts/Application/Ports/IAccountLinks';
import { DelegatedClaims, IDelegatedTokens } from '@Contexts/Accounts/Application/Ports/IDelegatedTokens';

import { LinkSubjectCommandEvent } from './LinkSubjectCommandEvent';
import { LinkedSubject, LinkSubjectCommandHandler } from './LinkSubjectCommandHandler';

/**
 * Linking through the handler (ADR 103): a token that proves nothing is an unknown subject; a known one is linked to the account
 * its email names when both sides verified it, and answered its standing link the second time, with nothing recorded twice.
 */
const ISSUER = 'https://tenant.example.auth0.com/';
const at = () => new Date('2026-11-28T10:00:00Z');

function claimsOf(email: string | null, emailVerified = true): DelegatedClaims {
  return {
    issuer: ISSUER,
    subject: `auth0|${email ?? 'nobody'}`,
    email,
    emailVerified,
    clientId: 'client-1',
    scopes: ['booking:read'],
    expiresAt: new Date('2026-11-28T11:00:00Z'),
    tokenId: null,
  };
}

/** Knows the tokens `token:<email>` and `token:<email>:unverified`; anything else proves nothing. */
const tokens: IDelegatedTokens = {
  async verify(token) {
    const [kind, email, flag] = token.split(':');
    if (kind !== 'token' || !email) return null;
    return claimsOf(email, flag !== 'unverified');
  },
};

function accountsWith(...accounts: Account[]): IAccounts {
  return {
    async findByEmail(email: Email) {
      return accounts.find(account => account.email?.value === email.value) ?? null;
    },
    async findById(id: string) {
      return accounts.find(account => account._id.value === id) ?? null;
    },
    async findIdsNotWelcomed() {
      return [];
    },
    async save() {
      return Result.ok();
    },
  };
}

function linksInMemory(): IAccountLinks & { all: AccountLink[] } {
  const all: AccountLink[] = [];
  return {
    all,
    async findById(id) {
      return all.find(link => link._id.value === id) ?? null;
    },
    async findStanding(issuer, subject) {
      return all.find(link => link.issuer === issuer && link.subject === subject && link.stands) ?? null;
    },
    async save(link) {
      if (!all.includes(link)) all.push(link);
      return Result.ok();
    },
  };
}

function registered(email: string, verified: boolean): Account {
  const account = Account.register({
    today: '2026-01-15',
    email: Email.create(email).data!,
    passwordHash: 'hash',
    roles: AccountRoles.create(['traveller']).data!,
    language: AccountLanguage.create('en').data!,
  });
  account.pullDomainEvents();
  if (verified) {
    const code = '123456';
    account.requestEmailVerification({ code, at: at(), validForSeconds: 900 });
    account.verifyEmail({ code, at: at() });
    account.pullDomainEvents();
  }
  return account;
}

const context = () =>
  new ExecutionContext({
    traceId: 'trace',
    auth: {},
    eventBus: new InMemoryEventBus({ eventEmitter: new EventEmitter(), clock: () => new Date() }),
  });

async function link(handler: LinkSubjectCommandHandler, token: string): Promise<IResult<unknown>> {
  return handler.execute(LinkSubjectCommandEvent.set({ token }), context());
}

describe('LinkSubjectCommandHandler', () => {
  it('anyone may ask: the token is the proof', () => {
    expect(LinkSubjectCommandHandler.anonymous).toBe(true);
  });

  it('links a verified subject to the account its email names, once; the second call answers the same link', async () => {
    const ana = registered('ana@example.com', true);
    const links = linksInMemory();
    const handler = new LinkSubjectCommandHandler(tokens, links, accountsWith(ana), at);

    const first = await link(handler, 'token:ana@example.com');
    expect(first.isSuccess()).toBe(true);
    const linked = first.data as LinkedSubject;
    expect(linked.accountId).toBe(ana._id.value);
    expect(links.all).toHaveLength(1);
    expect(links.all[0].pullDomainEvents()).toHaveLength(0); // published by the handler, pulled already

    const second = await link(handler, 'token:ana@example.com');
    expect(second.isSuccess()).toBe(true);
    expect((second.data as LinkedSubject).id).toBe(linked.id);
    expect(links.all).toHaveLength(1);
  });

  it('refuses a token that proves nothing, an email nobody has, and an email the issuer does not vouch for, as an unknown subject', async () => {
    const handler = new LinkSubjectCommandHandler(tokens, linksInMemory(), accountsWith(), at);

    const nothing = await link(handler, 'garbage');
    expect(nothing.isFailure() && nothing.error.type).toBe('UnknownSubject');

    const nobody = await link(handler, 'token:nobody@example.com');
    expect(nobody.isFailure() && nobody.error.type).toBe('UnknownSubject');

    const unvouched = new LinkSubjectCommandHandler(
      tokens,
      linksInMemory(),
      accountsWith(registered('ana@example.com', true)),
      at,
    );
    const refused = await link(unvouched, 'token:ana@example.com:unverified');
    expect(refused.isFailure() && refused.error.type).toBe('UnknownSubject');
  });

  it('refuses, by name, an account that has not verified its email on OpenStay', async () => {
    const handler = new LinkSubjectCommandHandler(
      tokens,
      linksInMemory(),
      accountsWith(registered('bob@example.com', false)),
      at,
    );
    const refused = await link(handler, 'token:bob@example.com');
    expect(refused.isFailure() && refused.error.type).toBe('AccountEmailNotVerified');
  });

  it('never links a closed account: it has no email to match', async () => {
    const closed = registered('eve@example.com', true);
    closed.close({ staysToCome: false });
    const handler = new LinkSubjectCommandHandler(tokens, linksInMemory(), accountsWith(closed), at);
    const refused = await link(handler, 'token:eve@example.com');
    expect(refused.isFailure() && refused.error.type).toBe('UnknownSubject');
  });
});
