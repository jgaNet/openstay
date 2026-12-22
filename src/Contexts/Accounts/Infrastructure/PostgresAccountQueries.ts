import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Email } from '@SharedKernel/Domain';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import {
  AccountCredentials,
  AccountFoundByEmailView,
  AccountView,
  AdministeredAccountView,
  TermsAcceptanceView,
  TraderInformationView,
} from '@Contexts/Accounts/Domain/Account/AccountReadModels';
import { Administrators } from '@Contexts/Accounts/Domain/Account/Administrators';
import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { digestOfActing } from '@Contexts/Accounts/Domain/ActingSession/ActingDigest';

type ViewRow = {
  id: string;
  email: string;
  roles: string;
  email_verified: number;
  two_factor_secret: string | null;
};

function toView(row: ViewRow): AccountView {
  return {
    id: row.id,
    email: row.email,
    roles: JSON.parse(row.roles),
    emailVerified: row.email_verified === 1,
    twoFactor: row.two_factor_secret !== null,
  };
}

/** The accounts' read models, read from the same table the aggregates are saved to. */
export class PostgresAccountQueries implements IAccountQueries {
  constructor(
    private readonly database: PostgresDatabase,
    private readonly administrators: Administrators,
  ) {}

  async findView(id: string): Promise<AccountView | null> {
    const row = await this.database.get<ViewRow>(
      'SELECT id, email, roles, email_verified, two_factor_secret FROM accounts WHERE id = ? AND email IS NOT NULL',
      id,
    );
    return row ? toView(row) : null;
  }

  async findWelcomedOn(id: string): Promise<string | null> {
    const row = await this.database.get<{ welcomed_on: string | null }>(
      'SELECT welcomed_on FROM accounts WHERE id = ? AND email IS NOT NULL',
      id,
    );
    return row?.welcomed_on ?? null;
  }

  async findViewByEmail(email: Email): Promise<AccountView | null> {
    const row = await this.database.get<ViewRow>(
      'SELECT id, email, roles, email_verified, two_factor_secret FROM accounts WHERE email = ?',
      email.value,
    );
    return row ? toView(row) : null;
  }

  async findAccountByEmail(email: Email): Promise<AccountFoundByEmailView | null> {
    const row = await this.database.get<{
      id: string;
      email: string;
      roles: string;
      two_factor_secret: string | null;
      suspended: number;
    }>('SELECT id, email, roles, two_factor_secret, suspended FROM accounts WHERE email = ?', email.value);
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      roles: JSON.parse(row.roles) as AccountRole[],
      twoFactor: row.two_factor_secret !== null,
      suspended: row.suspended === 1,
      digest: digestOfActing({ accountId: row.id, email: row.email }),
    };
  }

  async findAdministeredView(id: string): Promise<AdministeredAccountView | null> {
    const row = await this.database.get<{
      id: string;
      email: string | null;
      roles: string;
      suspended: number;
      demo: number;
    }>('SELECT id, email, roles, suspended, demo FROM accounts WHERE id = ?', id);
    if (!row) return null;

    const status = row.email === null ? 'closed' : row.suspended === 1 ? 'suspended' : 'active';
    return {
      id: row.id,
      email: row.email,
      roles: JSON.parse(row.roles) as AccountRole[],
      status,
      demo: row.demo === 1,
    };
  }

  async isCurrentSession(id: string, sessionEpoch: number): Promise<boolean> {
    // A closed account has no email: its tokens prove nothing any more, whatever their epoch (ADR 155).
    const row = await this.database.get<{ id: string }>(
      'SELECT id FROM accounts WHERE id = ? AND session_epoch = ? AND suspended = 0 AND email IS NOT NULL',
      id,
      sessionEpoch,
    );
    return Boolean(row);
  }

  async isDemo(id: string): Promise<boolean> {
    const row = await this.database.get<{ id: string }>('SELECT id FROM accounts WHERE id = ? AND demo = 1', id);
    return Boolean(row);
  }

  async isTester(id: string): Promise<boolean> {
    const row = await this.database.get<{ id: string }>('SELECT id FROM accounts WHERE id = ? AND tester = 1', id);
    return Boolean(row);
  }

  async findOpenAccountIds(): Promise<string[]> {
    const rows = await this.database.all<{ id: string }>(
      'SELECT id FROM accounts WHERE email IS NOT NULL AND demo = 0 ORDER BY id',
    );
    return rows.map(each => each.id);
  }

  async findOpenAmong(ids: string[]): Promise<string[]> {
    return [...(await this.findEmails(ids)).keys()];
  }

  async findEmails(ids: string[]): Promise<Map<string, string>> {
    const emails = new Map<string, string>();
    if (!ids.length) return emails;
    const rows = await this.database.all<{ id: string; email: string }>(
      `SELECT id, email FROM accounts WHERE email IS NOT NULL AND id IN (${ids.map(() => '?').join(', ')})`,
      ...ids,
    );
    for (const row of rows) emails.set(row.id, row.email);
    return emails;
  }

  /** An administrator's account is open, not suspended, and its address in ADMIN_EMAILS is verified (ADR 41, ADR 155). */
  async findAdministratorIds(): Promise<string[]> {
    const emails = this.administrators.all();
    if (!emails.length) return [];
    const rows = await this.database.all<{ id: string }>(
      `SELECT id FROM accounts WHERE email IS NOT NULL AND email_verified = 1 AND suspended = 0 AND LOWER(email) IN (${emails.map(() => '?').join(', ')}) ORDER BY id`,
      ...emails,
    );
    return rows.map(each => each.id);
  }

  /**
   * Whether the account is an administrator: its address is in ADMIN_EMAILS and verified, it is open and not suspended (ADR 155).
   * An address on the list that nobody proved is nobody's: whoever signed up with it is no administrator.
   */
  async isAdministrator(id: string): Promise<boolean> {
    const row = await this.database.get<{ email: string }>(
      'SELECT email FROM accounts WHERE id = ? AND email IS NOT NULL AND email_verified = 1 AND suspended = 0',
      id,
    );
    return row !== undefined && this.administrators.includes(row.email);
  }

  async findTraderInformation(id: string): Promise<TraderInformationView | null> {
    const row = await this.database.get<{
      trader_legal_name: string | null;
      trader_registration_number: string | null;
      trader_address: string | null;
      trader_mediator_name: string | null;
      trader_mediator_website: string | null;
    }>(
      'SELECT trader_legal_name, trader_registration_number, trader_address, trader_mediator_name, trader_mediator_website FROM accounts WHERE id = ?',
      id,
    );
    if (
      !row ||
      row.trader_legal_name === null ||
      row.trader_registration_number === null ||
      row.trader_address === null
    ) {
      return null;
    }
    return {
      legalName: row.trader_legal_name,
      registrationNumber: row.trader_registration_number,
      address: row.trader_address,
      mediator:
        row.trader_mediator_name === null || row.trader_mediator_website === null
          ? null
          : { name: row.trader_mediator_name, website: row.trader_mediator_website },
    };
  }

  async findLanguage(id: string): Promise<string | null> {
    const row = await this.database.get<{ language: string }>('SELECT language FROM accounts WHERE id = ?', id);
    return row ? row.language : null;
  }

  async findTermsAcceptance(id: string, at: Date): Promise<TermsAcceptanceView> {
    const account = await this.database.get<{ terms_accepted: string | null }>(
      'SELECT terms_accepted FROM accounts WHERE id = ?',
      id,
    );
    // The version in force at `at`: the one that took effect last, of two at the same instant the one published last.
    const current = await this.database.get<{ version_name: string; effective_at: string; seq: string }>(
      'SELECT version_name, effective_at, seq FROM terms_versions WHERE effective_at <= ? ORDER BY effective_at DESC, seq DESC LIMIT 1',
      at.toISOString(),
    );
    const accepted = account ? account.terms_accepted : null;
    // The version accepted covers the one in force when it is that one or one ordered after it: accepted in advance.
    const acceptedRow =
      accepted !== null
        ? await this.database.get<{ effective_at: string; seq: string }>(
            'SELECT effective_at, seq FROM terms_versions WHERE version_name = ?',
            accepted,
          )
        : undefined;
    const coversCurrent =
      !!current &&
      !!acceptedRow &&
      (acceptedRow.effective_at > current.effective_at ||
        (acceptedRow.effective_at === current.effective_at && Number(acceptedRow.seq) >= Number(current.seq)));
    return {
      current: current ? current.version_name : null,
      accepted,
      coversCurrent,
    };
  }

  async findTermsAccepted(id: string): Promise<string | null> {
    const row = await this.database.get<{ terms_accepted: string | null }>(
      'SELECT terms_accepted FROM accounts WHERE id = ?',
      id,
    );
    return row ? row.terms_accepted : null;
  }

  async findCredentials(email: Email): Promise<AccountCredentials | null> {
    const row = await this.database.get<{
      id: string;
      password_hash: string;
      suspended: number;
      session_epoch: number;
    }>('SELECT id, password_hash, suspended, session_epoch FROM accounts WHERE email = ?', email.value);
    return row
      ? { id: row.id, passwordHash: row.password_hash, suspended: row.suspended === 1, sessionEpoch: row.session_epoch }
      : null;
  }
}
