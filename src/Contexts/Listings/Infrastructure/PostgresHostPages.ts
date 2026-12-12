import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { HostPage, HostPageOwner } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { IHostPageRepository } from '@Contexts/Listings/Domain/HostPage/Ports/IHostPageRepository';

/**
 * One row a page (the direct-channel storm): its owner, one page each, and its name, unique over every page, both held by the
 * store so that of two pages opened at once under one name or for one owner the second is a conflict, re-decided as the refusal
 * it is. `picked_json` is the listings picked, in the order picked, null until the owner picks.
 */
export const HOST_PAGES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS host_pages (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    owner_kind TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    name TEXT NOT NULL UNIQUE,
    picked_json TEXT,
    version INTEGER NOT NULL,
    UNIQUE (owner_kind, owner_id)
  );
`;

export type HostPageRow = {
  id: string;
  owner_kind: 'account' | 'organisation';
  owner_id: string;
  name: string;
  picked_json: string | null;
  version: number;
};

/**
 * The pages in the database. The version is the optimistic-concurrency check (ADR 8): a page read at version n is stored at
 * n + 1 only if its row is still at n; a name or an owner another row took since is a conflict too, which the handler re-decides.
 */
export class PostgresHostPages implements IHostPageRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('listings', HOST_PAGES_SCHEMA);
  }

  async findById(id: string): Promise<HostPage | null> {
    const row = await this.database.get<HostPageRow>('SELECT * FROM host_pages WHERE id = ?', id);
    return row ? toPage(row) : null;
  }

  async isNameTaken(name: string): Promise<boolean> {
    return (await this.database.get('SELECT 1 FROM host_pages WHERE name = ?', name)) !== undefined;
  }

  async hasPage(owner: HostPageOwner): Promise<boolean> {
    return (
      (await this.database.get(
        'SELECT 1 FROM host_pages WHERE owner_kind = ? AND owner_id = ?',
        owner.kind,
        owner.id,
      )) !== undefined
    );
  }

  async save(page: HostPage): Promise<IResult<undefined>> {
    const s = page.toSnapshot();
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Listings', 'The page changed since it was read', { id: s.id }));
    const picked = s.picked === null ? null : JSON.stringify(s.picked);

    // `ON CONFLICT DO NOTHING` says a name or an owner taken since without an error that would abort the transaction; the
    // handler re-reads, and the page then refuses it by name.
    if (page.version === 0) {
      const inserted = await this.database.run(
        'INSERT INTO host_pages (id, owner_kind, owner_id, name, picked_json, version) VALUES (?, ?, ?, ?, ?, 1) ON CONFLICT DO NOTHING',
        s.id,
        s.ownerKind,
        s.ownerId,
        s.name,
        picked,
      );
      return inserted === 0 ? conflict() : Result.ok();
    }

    const taken = await this.database.get('SELECT 1 FROM host_pages WHERE name = ? AND id <> ?', s.name, s.id);
    if (taken !== undefined) return conflict();
    try {
      const changed = await this.database.run(
        'UPDATE host_pages SET name = ?, picked_json = ?, version = ? WHERE id = ? AND version = ?',
        s.name,
        picked,
        page.version + 1,
        s.id,
        page.version,
      );
      return changed === 0 ? conflict() : Result.ok();
    } catch (error) {
      // A name another page took between the check and the write (PostgreSQL error 23505): re-decided as taken.
      if ((error as { code?: string }).code === '23505') return conflict();
      throw error;
    }
  }
}

function toPage(row: HostPageRow): HostPage {
  return HostPage.fromSnapshot({
    id: row.id,
    ownerKind: row.owner_kind,
    ownerId: row.owner_id,
    name: row.name,
    picked: row.picked_json === null ? null : (JSON.parse(row.picked_json) as string[]),
    version: row.version,
  });
}
