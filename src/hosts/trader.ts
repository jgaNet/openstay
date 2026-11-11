import type { Database } from '../database';
import { Refusal } from '../errors';

/** The trader information of a professional host, as it reads: its legal name, registration number and address. */
export interface TraderInformation {
  legalName: string;
  registrationNumber: string;
  address: string;
}

/** The longest legal name, registration number and address, in characters. */
export const LEGAL_NAME_MAX_LENGTH = 200;
export const REGISTRATION_NUMBER_MAX_LENGTH = 50;
export const ADDRESS_MAX_LENGTH = 500;

/** Checks one field: 1 to `max` characters (counted by code point), and not only spaces. It is kept as given. */
function checkField(value: string, label: string, max: number): string {
  const length = [...value].length;
  if (length < 1 || length > max || value.trim() === '') {
    throw new Refusal(400, `the ${label} is 1 to ${max} characters, and not only spaces`);
  }
  return value;
}

/** Checks trader information as a host gives it: each of its three fields is kept as given, or refused (400). */
export function checkTraderInformation(input: TraderInformation): TraderInformation {
  return {
    legalName: checkField(input.legalName, 'legal name', LEGAL_NAME_MAX_LENGTH),
    registrationNumber: checkField(input.registrationNumber, 'registration number', REGISTRATION_NUMBER_MAX_LENGTH),
    address: checkField(input.address, 'address', ADDRESS_MAX_LENGTH),
  };
}

interface Row {
  legal_name: string;
  registration_number: string;
  address: string;
}

/**
 * The trader information of the hosts (request 78). A host is professional while it has a row here, set by it and replaced when it
 * gives it again, and private again once it clears it. A host that never gave any is private. Its listings show the row as it stands,
 * so a change shows on every one of them at once; nothing is stored for a listing.
 */
export class HostTraders {
  constructor(private readonly database: Database) {}

  /** The host's trader information as it stands; `undefined` while the host is private. */
  async forHost(hostId: string): Promise<TraderInformation | undefined> {
    const row = (await this.database
      .prepare('SELECT legal_name, registration_number, address FROM host_trader_info WHERE host_id = ?')
      .get(hostId)) as Row | undefined;
    return row === undefined
      ? undefined
      : { legalName: row.legal_name, registrationNumber: row.registration_number, address: row.address };
  }

  /** Sets the host's trader information, replacing any it had. A refusal changes nothing. Answers what is kept. */
  async set(hostId: string, input: TraderInformation): Promise<TraderInformation> {
    const trader = checkTraderInformation(input);
    await this.database
      .prepare(
        `INSERT INTO host_trader_info (host_id, legal_name, registration_number, address) VALUES (?, ?, ?, ?)
         ON CONFLICT (host_id) DO UPDATE SET
           legal_name = EXCLUDED.legal_name,
           registration_number = EXCLUDED.registration_number,
           address = EXCLUDED.address`,
      )
      .run(hostId, trader.legalName, trader.registrationNumber, trader.address);
    return trader;
  }

  /** Makes the host private again. Clearing a host that is private already changes nothing. */
  async clear(hostId: string): Promise<void> {
    await this.database.prepare('DELETE FROM host_trader_info WHERE host_id = ?').run(hostId);
  }
}
