import { recordDecision } from '../audit/audit';
import { clockIso } from '../clock';
import type { Database, Row } from '../database';
import { Refusal } from '../errors';
import { inTransaction } from '../transactions';

/** One version of OpenStay's terms (request 98): its name, its text, and when it was published. */
export interface TermsVersion {
  version: string;
  text: string;
  publishedAt: string;
}

/** A version's name: 1 to 20 letters, digits, dots or dashes. */
const VERSION_PATTERN = /^[A-Za-z0-9.-]{1,20}$/;

/** The longest text of a version, in characters (code points). */
export const MAX_TERMS_CHARACTERS = 100_000;

/** Checks a version's name an administrator publishes. Returns it. Anything else is refused with a 422. */
export function checkTermsVersion(value: unknown): string {
  if (typeof value !== 'string' || !VERSION_PATTERN.test(value)) {
    throw new Refusal(422, 'the version is 1 to 20 letters, digits, dots or dashes');
  }
  return value;
}

/** Checks a version's text: 1 to 100,000 characters. Returns it. Anything else is refused with a 422. */
export function checkTermsText(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0 || [...value].length > MAX_TERMS_CHARACTERS) {
    throw new Refusal(422, `the text is from 1 to ${MAX_TERMS_CHARACTERS} characters`);
  }
  return value;
}

function toTerms(row: Row): TermsVersion {
  return {
    version: row.version as string,
    text: row.body as string,
    publishedAt: row.published_at as string,
  };
}

/**
 * The versions of OpenStay's terms (request 98). A version is published once and never changes; the one published last is the
 * current one. An account accepts the current version, and what needs it (a booking as its traveller, a publication as a host or a
 * manager) is refused (403) until it has. Each version published is an entry of the audit log.
 */
export class Terms {
  constructor(private readonly database: Database) {}

  /** The version published last, or `undefined` while none is published. */
  async current(): Promise<TermsVersion | undefined> {
    const row = await this.database
      .prepare('SELECT version, body, published_at FROM terms_versions ORDER BY seq DESC LIMIT 1')
      .get();
    return row && toTerms(row);
  }

  /** The version of that name, or `undefined` when it was never published. */
  async get(version: string): Promise<TermsVersion | undefined> {
    const row = await this.database
      .prepare('SELECT version, body, published_at FROM terms_versions WHERE version = ?')
      .get(version);
    return row && toTerms(row);
  }

  /**
   * Publishes a version as the current one, and writes its entry of the audit log in the same transaction. Refused (422) for a name
   * or a text that is not valid, and (409) for a version already published, in which case nothing is written.
   */
  async publish(adminId: string, versionInput: unknown, textInput: unknown): Promise<TermsVersion> {
    const version = checkTermsVersion(versionInput);
    const text = checkTermsText(textInput);
    return inTransaction(this.database, async () => {
      if ((await this.get(version)) !== undefined) {
        throw new Refusal(409, 'this version of the terms is already published');
      }
      const at = clockIso();
      await this.database
        .prepare('INSERT INTO terms_versions (version, body, published_at) VALUES (?, ?, ?)')
        .run(version, text, at);
      await recordDecision(this.database, {
        at,
        adminId: adminId,
        action: 'terms-published',
        subjectId: version,
        note: null,
      });
      return { version, text, publishedAt: at };
    });
  }

  /** The version the account accepted last, or `null` when it has accepted none. */
  async acceptedBy(accountId: string): Promise<string | null> {
    const row = await this.database.prepare('SELECT terms_accepted FROM accounts WHERE id = ?').get(accountId);
    return (row?.terms_accepted as string | null | undefined) ?? null;
  }

  /**
   * Records that the account accepts the current version, and answers it. Refused (409) for any other version, or any version when
   * none is published; then nothing is recorded.
   */
  async accept(accountId: string, input: unknown): Promise<string> {
    const current = await this.current();
    if (current === undefined || typeof input !== 'string' || input !== current.version) {
      throw new Refusal(409, 'only the current version of the terms can be accepted');
    }
    await this.database.prepare('UPDATE accounts SET terms_accepted = ? WHERE id = ?').run(current.version, accountId);
    return current.version;
  }

  /**
   * Lets an account do what needs the terms (request 98). While no version is published this lets it through and answers `null`;
   * once one is, the account must have accepted the current version, or it is refused (403). Answers the current version's name.
   */
  async requireAccepted(accountId: string): Promise<string | null> {
    const current = await this.current();
    if (current === undefined) {
      return null;
    }
    if ((await this.acceptedBy(accountId)) !== current.version) {
      throw new Refusal(403, 'accept the current terms first');
    }
    return current.version;
  }
}
