import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';

/**
 * An account as its owner reads it: `emailVerified` is false until the owner verifies the email (request 76), and `twoFactor` is false
 * until two-factor sign-in is turned on (request 77).
 */
export interface AccountView {
  id: string;
  email: string;
  roles: AccountRole[];
  emailVerified: boolean;
  twoFactor: boolean;
}

/** An account as its owner reads it on its own page: the view, and the language it reads its notices in (feature 86). */
export interface MyAccountView extends AccountView {
  language: string;
  /** The version of the terms the account accepted last, or null (request 98). */
  termsAccepted: string | null;
}

/**
 * The terms as an account stands on them at an instant: the version in force, and the one it accepted last, each or null (request 98);
 * `coversCurrent` when the one it accepted is the version in force or one that takes effect after it, accepted in advance (terms,
 * article 4.2): who accepted the terms to come stands on the ones in force until then.
 */
export interface TermsAcceptanceView {
  current: string | null;
  accepted: string | null;
  coversCurrent: boolean;
}

/** An account as an administrator reads it: `email` is null once it is closed, and `status` says which it is (request 66). */
export interface AdministeredAccountView {
  id: string;
  email: string | null;
  roles: AccountRole[];
  status: 'active' | 'suspended' | 'closed';
  /** Whether an administrator marked it as a demo account: every listing of the host is an example, booked by nobody. */
  demo: boolean;
}

/**
 * An account as an administrator finds it by its email, to act as it (ADR 125): its id is what a session is opened on, and whether
 * two-factor authentication is on and whether it is suspended are said beside its roles.
 */
export interface AccountFoundByEmailView {
  id: string;
  email: string;
  roles: AccountRole[];
  twoFactor: boolean;
  suspended: boolean;
  /** What an approval to act as it is bound to (ADR 158): the account and its email, as found. */
  digest: string;
}

/**
 * A professional host's trader information as its owner reads it, and as a listing shows it (request 78): who the business is.
 */
export interface TraderInformationView {
  legalName: string;
  registrationNumber: string;
  address: string;
  /** The consumer mediator the host adheres to (terms, article 6.9), or null while it named none. */
  mediator: { name: string; website: string } | null;
}

/** What signing in needs to know about an account: who it is, the hash to check a password against, and whether it may sign in. */
export interface AccountCredentials {
  id: string;
  passwordHash: string;
  suspended: boolean;
  sessionEpoch: number;
}
