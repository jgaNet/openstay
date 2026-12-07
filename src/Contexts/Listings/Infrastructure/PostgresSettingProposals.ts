import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { SettingProposal, SettingProposalSnapshot } from '@Contexts/Listings/Domain/SettingProposal/SettingProposal';
import { ISettingProposalRepository } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalRepository';
import { ISettingProposalQueries } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalQueries';
import { SettingProposalView } from '@Contexts/Listings/Domain/SettingProposal/SettingProposalReadModels';

/** One row per wording hosts proposed (ADR 124), keyed by how it reads; the decision is kept whole, once taken. */
export const SETTING_PROPOSALS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS setting_proposals (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    key TEXT NOT NULL UNIQUE,
    wording TEXT NOT NULL,
    family TEXT NOT NULL,
    opened_at TEXT NOT NULL,
    decision_json TEXT,
    version INTEGER NOT NULL
  );
`;

type Row = {
  id: string;
  key: string;
  wording: string;
  family: string;
  opened_at: string;
  decision_json: string | null;
  version: number;
};

function toProposal(row: Row): SettingProposal {
  return SettingProposal.fromSnapshot({
    id: row.id,
    key: row.key,
    wording: row.wording,
    family: row.family,
    openedAt: row.opened_at,
    decision:
      row.decision_json === null ? null : (JSON.parse(row.decision_json) as SettingProposalSnapshot['decision']),
    version: row.version,
  });
}

/**
 * The proposed settings in the database, and the queue an administrator reads. The version is the optimistic-concurrency check
 * (ADR 8): two administrators deciding the same proposal at once, the second re-reads it decided and is refused.
 */
export class PostgresSettingProposals implements ISettingProposalRepository, ISettingProposalQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('listings', SETTING_PROPOSALS_SCHEMA);
  }

  async findById(id: string): Promise<SettingProposal | null> {
    const row = await this.database.get<Row>('SELECT * FROM setting_proposals WHERE id = ?', id);
    return row ? toProposal(row) : null;
  }

  async findByKey(key: string): Promise<SettingProposal | null> {
    const row = await this.database.get<Row>('SELECT * FROM setting_proposals WHERE key = ?', key);
    return row ? toProposal(row) : null;
  }

  async findDecided(): Promise<SettingProposal[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM setting_proposals WHERE decision_json IS NOT NULL ORDER BY seq',
    );
    return rows.map(toProposal);
  }

  async save(proposal: SettingProposal): Promise<IResult<undefined>> {
    const s = proposal.toSnapshot();
    const decision = s.decision === null ? null : JSON.stringify(s.decision);
    if (proposal.version === 0) {
      const inserted = await this.database.run(
        'INSERT INTO setting_proposals (id, key, wording, family, opened_at, decision_json, version) VALUES (?, ?, ?, ?, ?, ?, 1) ON CONFLICT (key) DO NOTHING',
        s.id,
        s.key,
        s.wording,
        s.family,
        s.openedAt,
        decision,
      );
      // Two listings proposing the same new words at once: the second finds them opened when it re-reads (CONC-OPTIMISTIC).
      if (inserted === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Listings', 'The words were proposed meanwhile', { key: s.key }),
        );
      }
      return Result.ok();
    }
    const changes = await this.database.run(
      'UPDATE setting_proposals SET family = ?, decision_json = ?, version = ? WHERE id = ? AND version = ?',
      s.family,
      decision,
      proposal.version + 1,
      s.id,
      proposal.version,
    );
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Listings', 'The setting proposal changed since it was read', { id: s.id }),
      );
    }
    return Result.ok();
  }

  async waiting(): Promise<SettingProposalView[]> {
    const rows = await this.database.all<Row>(
      'SELECT * FROM setting_proposals WHERE decision_json IS NULL ORDER BY seq',
    );
    const views: SettingProposalView[] = [];
    for (const row of rows) {
      const listings = await this.database.all<{ id: string; title: string; host_id: string }>(
        'SELECT id, title, host_id FROM listings WHERE proposed_settings_json::jsonb @> ?::jsonb ORDER BY seq',
        JSON.stringify([{ key: row.key }]),
      );
      views.push({
        id: row.id,
        wording: row.wording,
        family: row.family,
        openedAt: row.opened_at,
        listings: listings.map(each => ({ id: each.id, title: each.title, hostId: each.host_id })),
      });
    }
    return views;
  }
}
