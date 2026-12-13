import { Id } from '@Architecture/Domain';

import { AccountLink } from './AccountLink';
import { SubjectLinkedEvent, SubjectUnlinkedEvent } from './AccountLinkEvents';

const at = new Date('2026-11-28T10:00:00Z');
const claims = {
  issuer: 'https://tenant.example.auth0.com/',
  subject: 'auth0|abc',
  email: 'ana@example.com',
  emailVerified: true,
};

describe('AccountLink', () => {
  it('links a subject to the account its email names, when both sides verified the email, and records it', () => {
    const account = { id: Id.generate(), emailVerified: true };
    const linked = AccountLink.link({ claims, account, at });

    expect(linked.isSuccess()).toBe(true);
    const link = linked.data!;
    expect(link.accountId.equals(account.id)).toBe(true);
    expect(link.issuer).toBe(claims.issuer);
    expect(link.subject).toBe(claims.subject);
    expect(link.stands).toBe(true);
    expect(link.version).toBe(0);
    expect(link.pullDomainEvents()).toEqual([
      SubjectLinkedEvent.set({
        linkId: link._id.value,
        accountId: account.id.value,
        issuer: claims.issuer,
        subject: claims.subject,
      }),
    ]);
  });

  it('refuses a subject nobody answers to: no email, an email the issuer does not vouch for, no account with it', () => {
    const account = { id: Id.generate(), emailVerified: true };

    const noEmail = AccountLink.link({ claims: { ...claims, email: null }, account, at });
    expect(noEmail.isFailure() && noEmail.error.type).toBe('UnknownSubject');

    const unvouched = AccountLink.link({ claims: { ...claims, emailVerified: false }, account, at });
    expect(unvouched.isFailure() && unvouched.error.type).toBe('UnknownSubject');

    const noAccount = AccountLink.link({ claims, account: null, at });
    expect(noAccount.isFailure() && noAccount.error.type).toBe('UnknownSubject');
  });

  it('refuses, by name, an account that has not verified the email on Port Ouvert', () => {
    const refused = AccountLink.link({ claims, account: { id: Id.generate(), emailVerified: false }, at });
    expect(refused.isFailure() && refused.error.type).toBe('AccountEmailNotVerified');
  });

  it('is rebuilt from storage without recording anything, and throws on a time it cannot read', () => {
    const stored = AccountLink.fromSnapshot({
      id: Id.generate().value,
      accountId: Id.generate().value,
      issuer: claims.issuer,
      subject: claims.subject,
      linkedAt: at.toISOString(),
      unlinkedAt: null,
      version: 1,
    });

    expect(stored.pullDomainEvents()).toEqual([]);
    expect(stored.stands).toBe(true);
    expect(stored.toSnapshot().linkedAt).toBe(at.toISOString());
    expect(() =>
      AccountLink.fromSnapshot({
        id: 'a',
        accountId: 'b',
        issuer: claims.issuer,
        subject: claims.subject,
        linkedAt: 'yesterday',
        unlinkedAt: null,
        version: 1,
      }),
    ).toThrow();
  });

  it('is removed by its account alone, once, and records it', () => {
    const account = { id: Id.generate(), emailVerified: true };
    const link = AccountLink.link({ claims, account, at }).data!;
    link.pullDomainEvents();
    const later = new Date('2026-12-01T10:00:00Z');

    const stranger = link.unlink({ by: Id.generate(), at: later });
    expect(stranger.isFailure() && stranger.error.type).toBe('NotYourLink');
    expect(link.stands).toBe(true);

    expect(link.unlink({ by: account.id, at: later }).isSuccess()).toBe(true);
    expect(link.stands).toBe(false);
    expect(link.toSnapshot().unlinkedAt).toBe(later.toISOString());
    expect(link.pullDomainEvents()).toEqual([
      SubjectUnlinkedEvent.set({ linkId: link._id.value, accountId: account.id.value }),
    ]);

    const again = link.unlink({ by: account.id, at: later });
    expect(again.isFailure() && again.error.type).toBe('LinkAlreadyRemoved');
  });
});
