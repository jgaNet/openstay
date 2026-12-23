import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  InvoicingDetails,
  InvoicingDetailsSnapshot,
} from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetails';
import { InvoicingDetailsView } from '@Contexts/Payments/Domain/InvoicingDetails/InvoicingDetailsReadModels';
import { IInvoicingDetailsQueries } from '@Contexts/Payments/Domain/InvoicingDetails/Ports/IInvoicingDetailsQueries';
import { IInvoicingDetailsRepository } from '@Contexts/Payments/Domain/InvoicingDetails/Ports/IInvoicingDetailsRepository';

import { invoicingLock } from './PostgresInvoices';

/** One row the invoicing details of a host (traveller invoices): `host_id` is unique, a host has one set. */
export const INVOICING_DETAILS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS invoicing_details (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    registration_number TEXT,
    vat_number TEXT,
    vat_mention TEXT NOT NULL,
    declared_at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
`;

type Row = {
  id: string;
  host_id: string;
  name: string;
  address: string;
  registration_number: string | null;
  vat_number: string | null;
  vat_mention: string;
  declared_at: string;
  version: number;
};

/**
 * The hosts' invoicing details in the database. New details are written at version 0 and stored at 1; a change is stored at the version
 * it was read at plus one, and only if the row is still at that version (a conflict otherwise, and so is a second first write for a host).
 */
export class PostgresInvoicingDetails implements IInvoicingDetailsRepository, IInvoicingDetailsQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', INVOICING_DETAILS_SCHEMA);
  }

  async findByHost(hostId: string): Promise<InvoicingDetails | null> {
    // Read under the host's invoicing lock (ADR 217, ADR 214 I8): declared details and the invoices that await them are one decision.
    await this.database.lock(invoicingLock(hostId));
    const row = await this.database.get<Row>('SELECT * FROM invoicing_details WHERE host_id = ?', hostId);
    return row ? InvoicingDetails.fromSnapshot(toSnapshot(row)) : null;
  }

  async findViewByHost(hostId: string): Promise<InvoicingDetailsView | null> {
    const row = await this.database.get<Row>('SELECT * FROM invoicing_details WHERE host_id = ?', hostId);
    if (!row) return null;
    return {
      declared: true,
      name: row.name,
      address: row.address,
      registrationNumber: row.registration_number,
      vatNumber: row.vat_number,
      vatMention: row.vat_mention,
    };
  }

  async save(details: InvoicingDetails): Promise<IResult<undefined>> {
    const s = details.toSnapshot();
    await this.database.lock(invoicingLock(s.hostId));
    try {
      const changes =
        details.version === 0
          ? await this.database.run(
              `INSERT INTO invoicing_details (id, host_id, name, address, registration_number, vat_number, vat_mention, declared_at, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1) ON CONFLICT (host_id) DO NOTHING`,
              s.id,
              s.hostId,
              s.name,
              s.address,
              s.registrationNumber,
              s.vatNumber,
              s.vatMention,
              s.declaredAt,
            )
          : await this.database.run(
              `UPDATE invoicing_details SET name = ?, address = ?, registration_number = ?, vat_number = ?, vat_mention = ?,
                      declared_at = ?, version = ? WHERE id = ? AND version = ?`,
              s.name,
              s.address,
              s.registrationNumber,
              s.vatNumber,
              s.vatMention,
              s.declaredAt,
              details.version + 1,
              s.id,
              details.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'Invoicing details changed under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: Row): InvoicingDetailsSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    name: row.name,
    address: row.address,
    registrationNumber: row.registration_number,
    vatNumber: row.vat_number,
    vatMention: row.vat_mention,
    declaredAt: row.declared_at,
    version: row.version,
  };
}
