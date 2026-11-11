import { createHash, randomBytes } from 'node:crypto';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';
import { acceptedStep, base32Decode, base32Encode, SECRET_BYTES } from './totp';

/** The recovery codes confirming two-factor sign-in answers: ten, all different. */
export const RECOVERY_CODE_COUNT = 10;

const WRONG_OR_USED = 'the code is wrong or has been used: wait for the next code';

/** A second proof of a sign-in or a change: a code of the authenticator app, or an unused recovery code. */
export interface SecondProof {
  code?: string;
  recoveryCode?: string;
}

interface TwoFactorRow {
  two_factor_secret: string | null;
  two_factor_enabled_at: string | null;
  two_factor_step: number | null;
}

/** A recovery code as the account types it and as it is kept: lower case, without the dashes it is shown with. */
function normalizeRecoveryCode(code: string): string {
  return code.toLowerCase().replace(/[\s-]/g, '');
}

function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}

/** A recovery code as it is shown: ten random bytes, in hex, in four groups of five characters. */
function formatRecoveryCode(bytes: Buffer): string {
  const hex = bytes.toString('hex');
  return [0, 5, 10, 15].map(start => hex.slice(start, start + 5)).join('-');
}

/** Ten recovery codes, all different, each as it is shown. */
function newRecoveryCodes(): string[] {
  const codes = new Map<string, string>();
  while (codes.size < RECOVERY_CODE_COUNT) {
    const shown = formatRecoveryCode(randomBytes(10));
    codes.set(normalizeRecoveryCode(shown), shown);
  }
  return [...codes.values()];
}

async function twoFactorRow(database: Database, accountId: string): Promise<TwoFactorRow> {
  const row = await database
    .prepare('SELECT two_factor_secret, two_factor_enabled_at, two_factor_step FROM accounts WHERE id = ?')
    .get<TwoFactorRow>(accountId);
  if (row === undefined) {
    throw new Refusal(401, 'sign in first');
  }
  return row;
}

/**
 * Accepts a second proof for an account whose two-factor sign-in is on (request 77): a code of its authenticator app, accepted for
 * a step no earlier than the last one used, or an unused recovery code, which is spent. Returns whether the proof is accepted; a
 * proof that is not writes nothing. An account whose two-factor sign-in is off has no second proof to give, so none is accepted.
 * Call it inside a transaction, so that two servers given the same proof at the same moment cannot both accept it.
 */
export async function acceptSecondProof(database: Database, accountId: string, proof: SecondProof): Promise<boolean> {
  const row = await twoFactorRow(database, accountId);
  if (row.two_factor_enabled_at === null) {
    return false;
  }
  if (proof.code !== undefined && row.two_factor_secret !== null) {
    const step = acceptedStep(base32Decode(row.two_factor_secret), proof.code, row.two_factor_step, Date.now());
    if (step !== undefined) {
      await database.prepare('UPDATE accounts SET two_factor_step = ? WHERE id = ?').run(step, accountId);
      return true;
    }
  }
  if (proof.recoveryCode !== undefined) {
    const spent = await database
      .prepare(
        'UPDATE two_factor_recovery_codes SET used_at = ? WHERE account_id = ? AND code_hash = ? AND used_at IS NULL',
      )
      .run(clockIso(), accountId, hashRecoveryCode(proof.recoveryCode));
    return spent.changes === 1;
  }
  return false;
}

/**
 * Two-factor sign-in (request 77). An account asks for a secret, which is new and random and replaces any it asked for before; it is
 * not on until the account confirms it with a code made from the secret. Confirming turns it on and answers ten recovery codes, which
 * replace any kept before. Turning it off takes a code or an unused recovery code, and spends the recovery codes. Each attempt runs in
 * one transaction under the database's write lock, so a code is used once across every server sharing the database. Codes follow the
 * machine's clock, never the OpenStay clock.
 */
export class TwoFactor {
  constructor(private readonly database: Database) {}

  /** Makes a new secret for the account, which replaces one asked for before. Refused (409) while two-factor sign-in is on. */
  async startSetup(accountId: string): Promise<string> {
    const secret = base32Encode(randomBytes(SECRET_BYTES));
    await inTransaction(this.database, async () => {
      const row = await twoFactorRow(this.database, accountId);
      if (row.two_factor_enabled_at !== null) {
        throw new Refusal(409, 'two-factor sign-in is already on');
      }
      await this.database.prepare('UPDATE accounts SET two_factor_secret = ? WHERE id = ?').run(secret, accountId);
    });
    return secret;
  }

  /**
   * Turns two-factor sign-in on with a code made from the waiting secret. Answers the recovery codes. Refused (409) while it is on or
   * no secret is waiting, and (422) for a code that is wrong or was used before.
   */
  async confirm(accountId: string, code: string): Promise<string[]> {
    return inTransaction(this.database, async () => {
      const row = await twoFactorRow(this.database, accountId);
      if (row.two_factor_enabled_at !== null) {
        throw new Refusal(409, 'two-factor sign-in is already on');
      }
      if (row.two_factor_secret === null) {
        throw new Refusal(409, 'no secret is waiting: ask for one first');
      }
      const step = acceptedStep(base32Decode(row.two_factor_secret), code, row.two_factor_step, Date.now());
      if (step === undefined) {
        throw new Refusal(422, WRONG_OR_USED);
      }
      const recoveryCodes = newRecoveryCodes();
      await this.database
        .prepare('UPDATE accounts SET two_factor_enabled_at = ?, two_factor_step = ? WHERE id = ?')
        .run(clockIso(), step, accountId);
      await this.database.prepare('DELETE FROM two_factor_recovery_codes WHERE account_id = ?').run(accountId);
      for (const shown of recoveryCodes) {
        await this.database
          .prepare('INSERT INTO two_factor_recovery_codes (account_id, code_hash, used_at) VALUES (?, ?, NULL)')
          .run(accountId, hashRecoveryCode(shown));
      }
      return recoveryCodes;
    });
  }

  /**
   * Turns two-factor sign-in off with a code or an unused recovery code, given one of the two and not both. Refused (409) while it is
   * off, (422) when neither is given or the proof is wrong. Its recovery codes are spent: turning it on again gives new ones.
   */
  async disable(accountId: string, proof: SecondProof): Promise<void> {
    if ((proof.code === undefined) === (proof.recoveryCode === undefined)) {
      throw new Refusal(422, 'give a code or a recovery code, one of them');
    }
    await inTransaction(this.database, async () => {
      const row = await twoFactorRow(this.database, accountId);
      if (row.two_factor_enabled_at === null) {
        throw new Refusal(409, 'two-factor sign-in is not on');
      }
      if (!(await acceptSecondProof(this.database, accountId, proof))) {
        throw new Refusal(422, WRONG_OR_USED);
      }
      await this.database
        .prepare('UPDATE accounts SET two_factor_secret = NULL, two_factor_enabled_at = NULL WHERE id = ?')
        .run(accountId);
      await this.database.prepare('DELETE FROM two_factor_recovery_codes WHERE account_id = ?').run(accountId);
    });
  }
}
