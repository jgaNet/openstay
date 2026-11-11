import { randomInt } from 'node:crypto';
import { clockIso, clockNow } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { Notice, Notices } from '../notices/notices';
import { inTransaction } from '../transactions';
import { checkEmail, emailKey } from './accounts';

/** How long a verification code is valid, in seconds, when `EMAIL_CODE_TTL_SECONDS` is not set. */
export const DEFAULT_EMAIL_CODE_TTL_SECONDS = 900;
/** The wrong codes after which the current code is spent: even the right one is refused until a new one is asked for. */
export const MAX_WRONG_CODES = 5;

/** Checks the lifetime of a verification code (`EMAIL_CODE_TTL_SECONDS`): a whole number of seconds, at least 1. Returns it. */
export function checkEmailCodeTtl(seconds: number): number {
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error('EMAIL_CODE_TTL_SECONDS is a whole number of seconds, at least 1');
  }
  return seconds;
}

interface AccountRow {
  email: string;
  email_verified_at: string | null;
}

interface CodeRow {
  code: string;
  expires_at: string;
  wrong: number;
}

/** What a verification attempt came to. Only `wrong` writes anything besides the verification itself. */
type Attempt = 'verified' | 'already-verified' | 'none' | 'spent' | 'expired' | 'wrong';

const REFUSALS: Record<Exclude<Attempt, 'verified'>, Refusal> = {
  'already-verified': new Refusal(409, 'the email is already verified'),
  none: new Refusal(409, 'no code is waiting: ask for one first'),
  spent: new Refusal(409, 'the code is spent: ask for a new one'),
  expired: new Refusal(409, 'the code has expired: ask for a new one'),
  wrong: new Refusal(422, 'the code is wrong'),
};

/**
 * Verifying an account's email (request 76). An account asks for a six-digit code, which is sent to its email as a security notice
 * (always, whatever its preferences) and is valid for `ttlSeconds`. Asking again gives a new code and the earlier one no longer works.
 * The account gives the code back to verify its email. A wrong code is refused and counted; after `MAX_WRONG_CODES` wrong codes the
 * current code is spent, so even the right one is refused until a new one is asked for. A change of email clears the verification
 * and the code: the new address must be verified on its own.
 *
 * Each attempt runs in one transaction under the database's write lock, so wrong codes given at the same moment, to any server,
 * each count. The expiry is read from what is stored at each attempt, so nothing is written when a code runs out.
 */
export class EmailVerifications {
  constructor(
    private readonly database: Database,
    private readonly notices: Notices,
    private readonly ttlSeconds: number = DEFAULT_EMAIL_CODE_TTL_SECONDS,
  ) {}

  /**
   * Stores a new code for the account and records its notice in the same transaction. Refused (409) when the email is already verified.
   * Returns the notice to deliver once the transaction has committed, or `undefined` when no notification service is configured.
   */
  async requestCode(accountId: string): Promise<Notice | undefined> {
    const notice = await inTransaction(this.database, async () => {
      const account = await this.account(accountId);
      if (account.email_verified_at !== null) {
        throw REFUSALS['already-verified'];
      }
      const now = clockNow();
      const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
      const expiresAt = new Date(now + this.ttlSeconds * 1000).toISOString();
      await this.database
        .prepare(
          `INSERT INTO email_codes (account_id, code, expires_at, wrong) VALUES (?, ?, ?, 0)
           ON CONFLICT (account_id) DO UPDATE SET code = EXCLUDED.code, expires_at = EXCLUDED.expires_at, wrong = 0`,
        )
        .run(accountId, code, expiresAt);
      return this.notices.recordEmailVerification(accountId, account.email, code, clockIso());
    });
    return notice;
  }

  /**
   * Verifies the account's email with `code`. Refused (409) when the email is already verified, when no code is waiting, when the code is
   * spent or has expired; refused (422) when it is wrong, which counts against the code. The right code verifies the email and is spent.
   */
  async verify(accountId: string, code: string): Promise<void> {
    const attempt = await inTransaction(this.database, async (): Promise<Attempt> => {
      const account = await this.account(accountId);
      if (account.email_verified_at !== null) {
        return 'already-verified';
      }
      const row = (await this.database
        .prepare('SELECT code, expires_at, wrong FROM email_codes WHERE account_id = ?')
        .get(accountId)) as CodeRow | undefined;
      if (row === undefined) {
        return 'none';
      }
      if (row.wrong >= MAX_WRONG_CODES) {
        return 'spent';
      }
      if (Date.parse(row.expires_at) <= clockNow()) {
        return 'expired';
      }
      if (row.code !== code) {
        await this.database.prepare('UPDATE email_codes SET wrong = wrong + 1 WHERE account_id = ?').run(accountId);
        return 'wrong';
      }
      await this.database.prepare('DELETE FROM email_codes WHERE account_id = ?').run(accountId);
      await this.database.prepare('UPDATE accounts SET email_verified_at = ? WHERE id = ?').run(clockIso(), accountId);
      return 'verified';
    });
    // Thrown outside the transaction, so a wrong code's count is kept.
    if (attempt !== 'verified') {
      throw REFUSALS[attempt];
    }
  }

  /**
   * Changes the account's email to `input`, checked as a sign-up's is (422), and unique whatever the case (409). The account then signs in
   * with the new email only. A change to a different address clears the verification and any code asked for before it. An unchanged
   * address changes nothing. Answers the email and whether it is verified.
   */
  async changeEmail(accountId: string, input: string): Promise<{ email: string; emailVerified: boolean }> {
    const email = checkEmail(input);
    return inTransaction(this.database, async () => {
      const account = await this.account(accountId);
      if (account.email === email) {
        return { email, emailVerified: account.email_verified_at !== null };
      }
      const taken = await this.database
        .prepare('SELECT id FROM accounts WHERE email_key = ? AND id <> ?')
        .get(emailKey(email), accountId);
      if (taken !== undefined) {
        throw new Refusal(409, 'an account with this email already exists');
      }
      await this.database
        .prepare('UPDATE accounts SET email = ?, email_key = ?, email_verified_at = NULL WHERE id = ?')
        .run(email, emailKey(email), accountId);
      await this.database.prepare('DELETE FROM email_codes WHERE account_id = ?').run(accountId);
      return { email, emailVerified: false };
    });
  }

  private async account(accountId: string): Promise<AccountRow> {
    const row = (await this.database
      .prepare('SELECT email, email_verified_at FROM accounts WHERE id = ?')
      .get(accountId)) as AccountRow | undefined;
    if (row === undefined) {
      throw new Refusal(401, 'sign in first');
    }
    return row;
  }
}
