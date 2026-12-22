import { Email } from '@SharedKernel/Domain';

import {
  AccountCredentials,
  AccountFoundByEmailView,
  AccountView,
  AdministeredAccountView,
  TermsAcceptanceView,
  TraderInformationView,
} from '@Contexts/Accounts/Domain/Account/AccountReadModels';

/**
 * The accounts as read models, for the screens, for signing in, and for the other contexts that ask
 * Accounts a fact about an account (Listings asks whether one is a host). Never an aggregate.
 * It lives in the Domain because another context's Infrastructure may read a Domain, not an Application (ADR 3).
 */
export interface IAccountQueries {
  findView(id: string): Promise<AccountView | null>;
  /** The day the open account's welcome stamp was stamped, `YYYY-MM-DD` (ADR 145); null before it is, or for no open account. */
  findWelcomedOn(id: string): Promise<string | null>;
  /** The account with this email, or null when none has it: how a member is brought in by its email. */
  findViewByEmail(email: Email): Promise<AccountView | null>;
  /** The account with this email as an administrator finds it, to act as it (ADR 125); null when none has it, a closed one included. */
  findAccountByEmail(email: Email): Promise<AccountFoundByEmailView | null>;
  /** The account as an administrator reads it, closed ones included (request 66). */
  findAdministeredView(id: string): Promise<AdministeredAccountView | null>;
  findCredentials(email: Email): Promise<AccountCredentials | null>;
  /**
   * The language the account reads its notices in, or null when there is no such account (feature 86). A closed account keeps its
   * language: it is read here, though its view is not.
   */
  findLanguage(id: string): Promise<string | null>;
  /**
   * The version of the terms in force at `at` and the one the account accepted last, each or null (request 98), and whether that one
   * covers the version in force: it is that version, or the next one announced, accepted in advance (terms, article 4.2). `accepted` is
   * null when there is no such account. Booking and Listings read it through their own ports, and decide what it refuses.
   */
  findTermsAcceptance(id: string, at: Date): Promise<TermsAcceptanceView>;
  /** The version of the terms the account accepted last, or null (request 98). */
  findTermsAccepted(id: string): Promise<string | null>;
  /**
   * The trader information the account declared, or null while it is private or there is no such account (request 78). Whether
   * the account is a host is the caller's to read from its view: this answers the stored information only.
   */
  findTraderInformation(id: string): Promise<TraderInformationView | null>;
  /**
   * Whether a token issued at `sessionEpoch` to the account still proves it: the account is open and not suspended, and nothing
   * moved its session epoch on since (request 66, ADR 68, ADR 155).
   */
  isCurrentSession(id: string, sessionEpoch: number): Promise<boolean>;
  /**
   * Whether an administrator marked the account as a demo account: every listing of the host is an example, booked by nobody. False
   * when there is no such account. Listings asks it through its own port, to show a listing as an example.
   */
  isDemo(id: string): Promise<boolean>;
  /**
   * Whether the account is a test account (ADR 212): its listings are test listings, which only test accounts read and book. False
   * when there is no such account. Listings and Payments ask it through their own ports.
   */
  isTester(id: string): Promise<boolean>;
  /** The ids of every open account (not closed) that is no demonstration account (ADR 133): everyone an administrator writes to. */
  findOpenAccountIds(): Promise<string[]>;
  /** Of the ids given, those of open accounts, demonstration ones included (ADR 133). */
  findOpenAmong(ids: string[]): Promise<string[]>;
  /** The email of each open account among the ids given, by id (ADR 133). */
  findEmails(ids: string[]): Promise<Map<string, string>>;
  /**
   * Whether the account is one of Akoste's administrators: Accounts decides it, from ADMIN_EMAILS (ADR 41), for an open account, not
   * suspended, whose address is verified (ADR 155).
   */
  isAdministrator(id: string): Promise<boolean>;
  /** The ids of the accounts of Akoste's administrators, whom Accounts decides from ADMIN_EMAILS, as `isAdministrator` does (ADR 155). */
  findAdministratorIds(): Promise<string[]>;
}
