import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';
import { Email } from '@SharedKernel/Domain';

import { Account, AccountSnapshot } from '@Contexts/Accounts/Domain/Account/Account';
import { RECOVERY_CODE_FORMAT, recoveryCodeHash } from '@Contexts/Accounts/Domain/Account/TwoFactor';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';

/**
 * A closed account keeps its row with no email and no password (ADR 52): a UNIQUE column takes any number of NULLs, so the
 * email is free again. The ALTERs bring a database created before closing, and before suspending (ADR 68), to the same shape;
 * an account made before demo accounts is none, `0`, until an administrator marks it as one, and the same holds of test accounts (ADR 212); an account made before the welcome
 * stamp has none, NULL, until it is stamped at the next start once its email is verified (ADR 145).
 */
export const ACCOUNTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    password_hash TEXT,
    roles TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS suspended INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS session_epoch INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS email_verified INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS email_code_id TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS email_code TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS email_code_expires_at TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS email_code_wrong INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS two_factor_pending_secret TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS two_factor_secret TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS two_factor_last_step INTEGER;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS two_factor_recovery TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS trader_legal_name TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS trader_registration_number TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS trader_address TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS trader_mediator_name TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS trader_mediator_website TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'en';
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS terms_accepted TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS demo INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS tester INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS password_reset_json TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS temporary_password_until TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS welcomed_on TEXT;
  ALTER TABLE accounts ADD COLUMN IF NOT EXISTS proof_attempts_json TEXT;
`;

/** What changed the accounts table once (ADR 209): a closed account keeps its row with no email and no password (ADR 52). */
export const ACCOUNTS_MIGRATIONS: [id: string, sql: string][] = [
  [
    '2026-12-07-accounts-closable',
    `
  ALTER TABLE accounts ALTER COLUMN email DROP NOT NULL;
  ALTER TABLE accounts ALTER COLUMN password_hash DROP NOT NULL;
`,
  ],
];

const COLUMNS =
  'id, email, password_hash, roles, suspended, session_epoch, email_verified, email_code_id, email_code, email_code_expires_at, email_code_wrong, two_factor_pending_secret, two_factor_secret, two_factor_last_step, two_factor_recovery, trader_legal_name, trader_registration_number, trader_address, trader_mediator_name, trader_mediator_website, language, terms_accepted, demo, tester, password_reset_json, welcomed_on, proof_attempts_json, temporary_password_until, version';

type Row = {
  id: string;
  email: string | null;
  password_hash: string | null;
  roles: string;
  suspended: number;
  demo: number;
  tester: number;
  session_epoch: number;
  email_verified: number;
  email_code_id: string | null;
  email_code: string | null;
  email_code_expires_at: string | null;
  email_code_wrong: number;
  two_factor_pending_secret: string | null;
  two_factor_secret: string | null;
  two_factor_last_step: number | null;
  two_factor_recovery: string | null;
  trader_legal_name: string | null;
  trader_registration_number: string | null;
  trader_address: string | null;
  trader_mediator_name: string | null;
  trader_mediator_website: string | null;
  language: string;
  terms_accepted: string | null;
  password_reset_json: string | null;
  temporary_password_until: string | null;
  welcomed_on: string | null;
  proof_attempts_json: string | null;
  version: number;
};

/**
 * The accounts in the database. The version is the optimistic-concurrency check (ADR 8): an account read at version n is
 * stored at n + 1 only if the row is still at n, and otherwise the save is a conflict the handler re-decides.
 */
export class PostgresAccounts implements IAccounts {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('accounts', ACCOUNTS_SCHEMA);
    for (const [id, sql] of ACCOUNTS_MIGRATIONS) database.migration(id, 'accounts', sql);
  }

  async findByEmail(email: Email): Promise<Account | null> {
    const row = await this.database.get<Row>(`SELECT ${COLUMNS} FROM accounts WHERE email = ?`, email.value);
    return row ? Account.fromSnapshot(toSnapshot(row)) : null;
  }

  async findById(id: string): Promise<Account | null> {
    const row = await this.database.get<Row>(`SELECT ${COLUMNS} FROM accounts WHERE id = ?`, id);
    return row ? Account.fromSnapshot(toSnapshot(row)) : null;
  }

  /** The open accounts whose email is verified and that have no welcome stamp yet: those made before it (ADR 145). */
  async findIdsNotWelcomed(): Promise<string[]> {
    const rows = await this.database.all<{ id: string }>(
      'SELECT id FROM accounts WHERE welcomed_on IS NULL AND email IS NOT NULL AND email_verified = 1 ORDER BY id',
    );
    return rows.map(row => row.id);
  }

  async save(account: Account): Promise<IResult<undefined>> {
    const snapshot = account.toSnapshot();

    if (account.version === 0) {
      await this.database.run(
        `INSERT INTO accounts (id, email, password_hash, roles, suspended, session_epoch, email_verified, email_code_id, email_code, email_code_expires_at, email_code_wrong, two_factor_pending_secret, two_factor_secret, two_factor_last_step, two_factor_recovery, trader_legal_name, trader_registration_number, trader_address, trader_mediator_name, trader_mediator_website, language, terms_accepted, demo, tester, password_reset_json, welcomed_on, proof_attempts_json, temporary_password_until, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        snapshot.id,
        snapshot.email,
        snapshot.passwordHash,
        JSON.stringify(snapshot.roles),
        flag(snapshot.suspended),
        snapshot.sessionEpoch,
        flag(snapshot.emailVerified),
        ...codeColumns(snapshot.emailCode),
        ...twoFactorColumns(snapshot),
        ...traderColumns(snapshot),
        snapshot.language,
        snapshot.termsAccepted,
        flag(snapshot.demo),
        flag(snapshot.tester),
        resetColumn(snapshot),
        snapshot.welcomedOn ?? null,
        proofAttemptsColumn(snapshot),
        snapshot.temporaryPasswordUntil ?? null,
        1,
      );
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE accounts SET email = ?, password_hash = ?, roles = ?, suspended = ?, session_epoch = ?, email_verified = ?, email_code_id = ?, email_code = ?, email_code_expires_at = ?, email_code_wrong = ?, two_factor_pending_secret = ?, two_factor_secret = ?, two_factor_last_step = ?, two_factor_recovery = ?, trader_legal_name = ?, trader_registration_number = ?, trader_address = ?, trader_mediator_name = ?, trader_mediator_website = ?, language = ?, terms_accepted = ?, demo = ?, tester = ?, password_reset_json = ?, welcomed_on = ?, proof_attempts_json = ?, temporary_password_until = ?, version = ? WHERE id = ? AND version = ?',
      snapshot.email,
      snapshot.passwordHash,
      JSON.stringify(snapshot.roles),
      flag(snapshot.suspended),
      snapshot.sessionEpoch,
      flag(snapshot.emailVerified),
      ...codeColumns(snapshot.emailCode),
      ...twoFactorColumns(snapshot),
      ...traderColumns(snapshot),
      snapshot.language,
      snapshot.termsAccepted,
      flag(snapshot.demo),
      flag(snapshot.tester),
      resetColumn(snapshot),
      snapshot.welcomedOn ?? null,
      proofAttemptsColumn(snapshot),
      snapshot.temporaryPasswordUntil ?? null,
      account.version + 1,
      snapshot.id,
      account.version,
    );

    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Accounts', 'The account changed since it was read', { id: snapshot.id }),
      );
    }
    return Result.ok();
  }
}

/**
 * The link waiting for a new password, as it was kept: a link kept before its token was hashed (ADR 155) kept the token itself, and is
 * forgotten as it is read; its account asks for a new one.
 */
function storedReset(column: string | null): AccountSnapshot['passwordReset'] {
  if (column === null) return null;
  const stored = JSON.parse(column) as { tokenHash?: unknown };
  return typeof stored.tokenHash === 'string' ? (stored as NonNullable<AccountSnapshot['passwordReset']>) : null;
}

/** The link waiting for a new password, as JSON, or null (ADR 128): the hash of its token, never the token (ADR 155). */
function resetColumn(snapshot: AccountSnapshot): string | null {
  return snapshot.passwordReset ? JSON.stringify(snapshot.passwordReset) : null;
}

/** What the account counts against guessing (ADR 155), as JSON: the codes sent to its email today and the wrong proofs given. */
function proofAttemptsColumn(snapshot: AccountSnapshot): string {
  return JSON.stringify({ emailCodeTally: snapshot.emailCodeTally ?? null, wrongProofs: snapshot.wrongProofs ?? [] });
}

/** The counts of a row; a row written before them counts nothing yet. */
function proofAttempts(column: string | null): Pick<AccountSnapshot, 'emailCodeTally' | 'wrongProofs'> {
  if (column === null) return { emailCodeTally: null, wrongProofs: [] };
  const stored = JSON.parse(column) as Pick<AccountSnapshot, 'emailCodeTally' | 'wrongProofs'>;
  return { emailCodeTally: stored.emailCodeTally ?? null, wrongProofs: stored.wrongProofs ?? [] };
}

function flag(value: boolean): number {
  return value ? 1 : 0;
}

/** The code's columns, in the order the statements name them: all null when no code is kept. */
function codeColumns(code: AccountSnapshot['emailCode']): [string | null, string | null, string | null, number] {
  return code ? [code.id, code.code, code.expiresAt, code.wrongCodes] : [null, null, null, 0];
}

/** The two-factor columns, in the order the statements name them: the pending secret, the secret on, its last step, and the recovery codes. */
function twoFactorColumns(snapshot: AccountSnapshot): [string | null, string | null, number | null, string | null] {
  const twoFactor = snapshot.twoFactor;
  return [
    snapshot.twoFactorPendingSecret,
    twoFactor?.secret ?? null,
    twoFactor?.lastStep ?? null,
    twoFactor ? JSON.stringify(twoFactor.recoveryCodes) : null,
  ];
}

/**
 * The trader columns, in the order the statements name them: all null while the host is private, and the mediator's two null while
 * it named none.
 */
function traderColumns(
  snapshot: AccountSnapshot,
): [string | null, string | null, string | null, string | null, string | null] {
  const trader = snapshot.trader;
  return trader
    ? [
        trader.legalName,
        trader.registrationNumber,
        trader.address,
        trader.mediator?.name ?? null,
        trader.mediator?.website ?? null,
      ]
    : [null, null, null, null, null];
}

/**
 * The recovery codes of a row, as hashes. A row written before they were hashed kept the codes themselves: each is hashed as it is
 * read, and the account's next save stores the hashes.
 */
export function storedRecoveryCodes(secret: string, column: string | null): string[] {
  const codes: string[] = JSON.parse(column ?? '[]');
  return codes.map(code => (RECOVERY_CODE_FORMAT.test(code) ? recoveryCodeHash(secret, code) : code));
}

function toSnapshot(row: Row): AccountSnapshot {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    roles: JSON.parse(row.roles),
    suspended: row.suspended === 1,
    demo: row.demo === 1,
    tester: row.tester === 1,
    passwordReset: storedReset(row.password_reset_json),
    welcomedOn: row.welcomed_on,
    temporaryPasswordUntil: row.temporary_password_until ?? null,
    ...proofAttempts(row.proof_attempts_json),
    sessionEpoch: row.session_epoch,
    emailVerified: row.email_verified === 1,
    emailCode:
      row.email_code === null
        ? null
        : {
            id: row.email_code_id as string,
            code: row.email_code,
            expiresAt: row.email_code_expires_at as string,
            wrongCodes: row.email_code_wrong,
          },
    twoFactorPendingSecret: row.two_factor_pending_secret,
    twoFactor:
      row.two_factor_secret === null
        ? null
        : {
            secret: row.two_factor_secret,
            lastStep: row.two_factor_last_step,
            recoveryCodes: storedRecoveryCodes(row.two_factor_secret, row.two_factor_recovery),
          },
    trader:
      row.trader_legal_name === null
        ? null
        : {
            legalName: row.trader_legal_name,
            registrationNumber: row.trader_registration_number as string,
            address: row.trader_address as string,
            mediator:
              row.trader_mediator_name === null
                ? null
                : { name: row.trader_mediator_name, website: row.trader_mediator_website as string },
          },
    language: row.language,
    termsAccepted: row.terms_accepted,
    version: row.version,
  };
}
