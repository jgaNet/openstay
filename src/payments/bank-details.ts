import { clockIso, clockNow } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';

/** The bank details a host is paid on directly, as the host reads them: its IBAN, its holder, and when the IBAN took its current value. */
export interface BankDetails {
  iban: string;
  holder: string;
  changedAt: string;
}

/** An IBAN changed less than this long ago (7 days, in milliseconds) is flagged as recently changed. */
export const RECENT_CHANGE_MS = 168 * 3_600_000;

/** The longest holder name, in characters. */
const HOLDER_MAX_LENGTH = 100;

/** The shape of an IBAN once spaces are gone and letters are upper-case: country, check digits, then 11 to 30 letters or digits. */
const IBAN_SHAPE = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;

/**
 * Checks an IBAN as a host gives it: spaces are ignored and letters may be in either case. It is kept upper-case, without spaces,
 * when it is of the right shape and its check digits are right: moved so its first four characters are last, with each letter
 * replaced by two digits (A = 10 … Z = 35), it leaves 1 when divided by 97. Anything else is refused (400). Returns the IBAN kept.
 */
export function normalizeIban(given: string): string {
  const iban = given.replace(/ /g, '').toUpperCase();
  if (!IBAN_SHAPE.test(iban)) {
    throw new Refusal(400, 'the IBAN is two letters, two digits, then 11 to 30 letters or digits');
  }
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  const numeric = [...rearranged].map(char => (/[A-Z]/.test(char) ? String(char.charCodeAt(0) - 55) : char)).join('');
  let remainder = 0;
  for (const digit of numeric) {
    remainder = (remainder * 10 + Number(digit)) % 97;
  }
  if (remainder !== 1) {
    throw new Refusal(400, 'the IBAN’s check digits are not right');
  }
  return iban;
}

/** Checks a holder's name: 1 to 100 characters, and not only spaces. It is kept as given. */
export function checkHolder(holder: string): string {
  const length = [...holder].length;
  if (length < 1 || length > HOLDER_MAX_LENGTH || holder.trim() === '') {
    throw new Refusal(400, 'the holder is 1 to 100 characters, and not only spaces');
  }
  return holder;
}

/**
 * Whether an IBAN that took its value at `changedAt` (ISO text) changed recently at `now`: less than `RECENT_CHANGE_MS` ago.
 * Read from the stored time and OpenStay's clock, so nothing is stored when it stops being recent.
 */
export function changedRecently(changedAt: string, now: number = clockNow()): boolean {
  return now - Date.parse(changedAt) < RECENT_CHANGE_MS;
}

interface Row {
  iban: string;
  holder: string;
  changed_at: string;
}

/** The bank details of the hosts: one per host, set and replaced by the host, and read by the travellers who pay its bookings. */
export class HostBankDetails {
  constructor(private readonly database: Database) {}

  /** The host's bank details as they stand; `undefined` while the host has none. */
  async forHost(hostId: string): Promise<BankDetails | undefined> {
    const row = (await this.database
      .prepare('SELECT iban, holder, changed_at FROM host_bank_details WHERE host_id = ?')
      .get(hostId)) as Row | undefined;
    return row === undefined ? undefined : { iban: row.iban, holder: row.holder, changedAt: row.changed_at };
  }

  /**
   * Sets the host's bank details, replacing any it had. The IBAN and the holder are checked first, and a refusal changes nothing.
   * The time the IBAN took its value is kept when the IBAN is the same as before, so only a different IBAN restarts it.
   */
  async set(hostId: string, givenIban: string, givenHolder: string): Promise<BankDetails> {
    const iban = normalizeIban(givenIban);
    const holder = checkHolder(givenHolder);
    await this.database.transaction(async () => {
      const current = await this.forHost(hostId);
      if (current === undefined) {
        await this.database
          .prepare('INSERT INTO host_bank_details (host_id, iban, holder, changed_at) VALUES (?, ?, ?, ?)')
          .run(hostId, iban, holder, clockIso());
      } else if (current.iban === iban) {
        await this.database.prepare('UPDATE host_bank_details SET holder = ? WHERE host_id = ?').run(holder, hostId);
      } else {
        await this.database
          .prepare('UPDATE host_bank_details SET iban = ?, holder = ?, changed_at = ? WHERE host_id = ?')
          .run(iban, holder, clockIso(), hostId);
      }
    });
    return (await this.forHost(hostId))!;
  }
}
